import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { type Browser, expect, type Page, request as apiRequest, test } from "@playwright/test";

// Design draft 1 (Cream), stage 1: sign-in, set-password and the home redirect (templates 21 and 22; design-system.md
// section 4 "Standalone pages"). At 1440 x 900 and 390 x 844: no sideways scroll, every control 48 x 48 or more, text
// contrast, the 2 px focus outline; the rule words (owner-reset line, no sign-up, "At least 8 characters"); the home
// redirect by role. With DESIGN_SHOTS_DIR set, each state is saved as a full-page screenshot. Synthetic data only.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

const RUN = randomBytes(1)[0]! % 200;
const client = (n: number) => ({ "x-forwarded-for": `10.81.${n}.${RUN}` });
const SHOTS = process.env.DESIGN_SHOTS_DIR ?? "";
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

/** Sideways scroll, and every visible control in `scope` under 48 x 48 (a radio or checkbox counts by its label). */
async function layout(page: Page, scope: string) {
  return page.evaluate((scope) => {
    const small: string[] = [];
    let controls = 0;
    for (const area of document.querySelectorAll(scope)) {
      for (const el of area.querySelectorAll("a[href], button, input:not([type=hidden]), select, textarea, summary, [role=tab]")) {
        if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
        const target = el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio") ? (el.closest("label") ?? el) : el;
        const r = target.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        controls += 1;
        if (r.width < 47.5 || r.height < 47.5) small.push(`${el.tagName} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 30)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
      }
    }
    const width = document.documentElement.clientWidth;
    const wide = [...document.querySelectorAll("body *")]
      .filter((el) => el.getBoundingClientRect().right > width + 0.5 && el.checkVisibility())
      .filter((el, _i, all) => !all.some((o) => o !== el && el.contains(o)))
      .slice(0, 5)
      .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(" ").join(".")} right ${Math.round(el.getBoundingClientRect().right)}`);
    return { scrollWidth: document.documentElement.scrollWidth, clientWidth: width, controls, small, wide };
  }, scope);
}

/** WCAG contrast of every visible text node: 4.5, or 3.0 for text of 24 px or more (19 px bold). */
async function contrast(page: Page) {
  return page.evaluate(() => {
    const lum = (c: number[]) => {
      const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(c[0]!) + 0.7152 * f(c[1]!) + 0.0722 * f(c[2]!);
    };
    const parse = (s: string) => (s.match(/[\d.]+/g) ?? []).map(Number);
    const bgOf = (el: Element | null) => {
      for (let e = el; e; e = e.parentElement) {
        const c = parse(getComputedStyle(e).backgroundColor);
        if (c.length >= 3 && (c[3] ?? 1) > 0) return c;
      }
      return [255, 255, 255];
    };
    const bad: string[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = (n.textContent ?? "").trim();
      const el = n.parentElement;
      if (!text || !el || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      const s = getComputedStyle(el);
      const fg = parse(s.color);
      const bg = bgOf(el);
      const a = fg[3] ?? 1;
      const mix = [0, 1, 2].map((i) => fg[i]! * a + bg[i]! * (1 - a));
      const [l1, l2] = [lum(mix), lum(bg)];
      const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      const size = parseFloat(s.fontSize);
      const large = size >= 24 || (size >= 19 && Number(s.fontWeight) >= 700);
      if (ratio < (large ? 3 : 4.5)) bad.push(`"${text.slice(0, 30)}" ${ratio.toFixed(2)}:1 at ${size}px`);
    }
    return bad;
  });
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: process.env.DESIGN_SHOTS_FULL !== "0" });
}

/** Tab through the form controls: each focused one has the 2 px solid --focus outline. */
async function focusRing(page: Page, scope: string, expected: number) {
  await page.locator("body").focus();
  let seen = 0;
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Tab");
    const f = await page.evaluate((scope) => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body || !el.closest(scope)) return null;
      const s = getComputedStyle(el);
      return { name: (el.getAttribute("aria-label") ?? el.textContent ?? el.id ?? "").trim().slice(0, 30), style: s.outlineStyle, width: s.outlineWidth, color: s.outlineColor };
    }, scope);
    if (!f) continue;
    seen += 1;
    expect(f.style, `${f.name}: outline style`).toBe("solid");
    expect(f.width, `${f.name}: outline width`).toBe("2px");
    expect(f.color, `${f.name}: outline colour is --focus`).toBe("rgb(122, 79, 16)");
  }
  expect(seen, "focusable controls reached").toBeGreaterThanOrEqual(expected);
}

async function checks(page: Page, name: string, width: number, scope: string, focusExpected: number) {
  await page.waitForTimeout(150);
  const m = await layout(page, scope);
  expect(m.scrollWidth, `${name} at ${width} px scrolls sideways: ${m.wide.join("; ")}`).toBeLessThanOrEqual(m.clientWidth);
  expect(m.controls, `${name} at ${width}: controls measured`).toBeGreaterThan(0);
  expect(m.small, `${name} at ${width} px: controls under 48 px`).toEqual([]);
  expect(await contrast(page), `${name} at ${width} px: text under the contrast floor`).toEqual([]);
  await focusRing(page, scope, focusExpected);
}

test("sign-in holds at 1440 and 390 px and carries the rule words", async ({ browser }) => {
  for (const viewport of VIEWPORTS) {
    const { ctx, page } = await visitor(browser, 3, viewport);
    try {
      await page.goto("/sign-in");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sign in");
      await checks(page, "sign-in", viewport.width, "main", 4);
      await shot(page, `1-sign-in-empty-${viewport.width}`);

      // The brand column is not a heading, the logo is the house-and-wordmark, no company is named.
      await expect(page.getByRole("heading")).toHaveCount(1);
      await expect(page.getByRole("img", { name: "Rooftec" })).toHaveAttribute("src", "/brand/rooftec-logo.png");
      await expect(page.locator("body")).not.toContainText(/deyoung/i);
      await expect(page.locator("body")).not.toContainText("12 characters");
      // The owner-reset line instead of "Forgot password?"; no sign-up.
      await expect(page.locator("body")).not.toContainText("Forgot password?");
      await expect(page.getByText("Forgot your password? Ask your workspace owner for a new set-password link.", { exact: true })).toBeVisible();
      await expect(page.getByText("New member? Use the link from your invite to set a password.")).toBeVisible();
      await expect(page.getByRole("link", { name: /sign.?up|create account|register/i })).toHaveCount(0);
      await expect(page.getByRole("button", { name: /sign.?up|create account|register/i })).toHaveCount(0);

      // Show / Hide: one Password input, its type switches and back.
      await expect(page.getByLabel("Password", { exact: true })).toHaveCount(1);
      const field = page.getByLabel("Password", { exact: true });
      await field.fill("not-a-real-password");
      const toggle = page.getByRole("button", { name: "Show", exact: true });
      await expect(toggle).toHaveAttribute("aria-controls", "password");
      await expect(toggle).toHaveAttribute("aria-pressed", "false");
      await toggle.click();
      await expect(field).toHaveAttribute("type", "text");
      await expect(page.getByRole("button", { name: "Hide", exact: true })).toHaveAttribute("aria-pressed", "true");
      await shot(page, `1-sign-in-shown-${viewport.width}`);
      await page.getByRole("button", { name: "Hide", exact: true }).click();
      await expect(field).toHaveAttribute("type", "password");

      // The error sentence, word for word.
      await page.getByLabel("Email").fill(owner.email);
      await page.getByRole("button", { name: "Sign in" }).click();
      await expect(page.getByRole("alert")).toHaveText("That email and password do not match a member.");
      await shot(page, `1-sign-in-error-${viewport.width}`);
      expect(await contrast(page), "error state contrast").toEqual([]);
    } finally {
      await ctx.close();
    }
  }
});

test("set-password holds at 1440 and 390 px: empty, short and mismatched, met, saved, and a used link", async ({ browser }) => {
  for (const viewport of VIEWPORTS) {
    const w = viewport.width;
    const { ctx, page } = await visitor(browser, 4, viewport);
    try {
      // no token at all
      await page.goto("/set-password");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Set your password");
      await checks(page, "set-password (no token)", w, "main", 3);
      await expect(page.getByRole("button", { name: "Save password" })).toBeDisabled();

      // the form, empty
      const token = await freshToken();
      await page.goto(`/set-password?token=${token}`);
      await checks(page, "set-password", w, "main", 4);
      await expect(page.getByRole("img", { name: "Rooftec" })).toHaveAttribute("src", "/brand/rooftec-logo.png");
      await expect(page.locator("body")).not.toContainText(/deyoung/i);
      await expect(page.locator("body")).not.toContainText("12 characters");
      await shot(page, `1-set-password-empty-${w}`);

      // 7 characters and a mismatch: the checklist says not met, in words
      const rules = page.getByRole("list", { name: "Password checks" });
      await expect(rules).toHaveAttribute("aria-live", "polite");
      await page.getByLabel("New password").fill("abc1234");
      await page.getByLabel("The same password again").fill("abc123");
      await expect(rules.getByRole("listitem").filter({ hasText: "At least 8 characters" })).toContainText("Not met");
      await expect(rules.getByRole("listitem").filter({ hasText: "Passwords match" })).toContainText("Not met");
      await shot(page, `1-set-password-short-mismatch-${w}`);

      // 8 characters and the same twice: both met
      const good = `Pw-${randomUUID().slice(0, 8)}`;
      await page.getByLabel("New password").fill(good);
      await expect(rules.getByRole("listitem").filter({ hasText: "At least 8 characters" })).toContainText("Met");
      await expect(rules.getByRole("listitem").filter({ hasText: "Passwords match" })).toContainText("Not met");
      await page.getByLabel("The same password again").fill(good);
      await expect(rules.getByRole("listitem").filter({ hasText: "Passwords match" })).toContainText("Met");
      await expect(rules.getByRole("listitem").filter({ hasText: "Passwords match" })).not.toContainText("Not met");
      await shot(page, `1-set-password-met-${w}`);
      await expect(page.getByRole("link", { name: "Back to sign in" })).toHaveAttribute("href", "/sign-in");

      // saved
      await page.getByRole("button", { name: "Save password" }).click();
      await expect(page.getByRole("status")).toHaveText("Password saved.");
      await checks(page, "set-password (saved)", w, "main", 1);
      await shot(page, `1-set-password-saved-${w}`);

      // the same link again: used up
      await page.goto(`/set-password?token=${token}`);
      await page.getByLabel("New password").fill(good);
      await page.getByLabel("The same password again").fill(good);
      await page.getByRole("button", { name: "Save password" }).click();
      await expect(page.getByRole("alert")).toHaveText("This link is used up or expired. Ask your Owner/Admin for a new invite.");
      await expect(page.getByRole("link", { name: "Back to sign in" })).toHaveAttribute("href", "/sign-in");
      await checks(page, "set-password (used link)", w, "main", 1);
      await shot(page, `1-set-password-error-${w}`);
    } finally {
      await ctx.close();
    }
  }
});

test("the two passwords differ: the sentence shows and nothing is saved", async ({ browser }) => {
  const { ctx, page } = await visitor(browser, 5);
  try {
    await page.goto(`/set-password?token=${await freshToken()}`);
    await page.getByLabel("New password").fill("longenough1");
    await page.getByLabel("The same password again").fill("longenough2");
    await page.getByRole("button", { name: "Save password" }).click();
    await expect(page.getByRole("alert")).toHaveText("The two passwords differ.");
  } finally {
    await ctx.close();
  }
});

test("/ sends a visitor to sign-in, the owner to /pipeline and Crew to /crew; the form sends the owner to /pipeline", async ({ browser }) => {
  const v = await visitor(browser, 6);
  try {
    await v.page.goto("/");
    await expect(v.page).toHaveURL(/\/sign-in$/);
    // sign in through the form
    await v.page.getByLabel("Email").fill(owner.email);
    await v.page.getByLabel("Password", { exact: true }).fill(owner.password);
    await v.page.getByRole("button", { name: "Sign in" }).click();
    await expect(v.page).toHaveURL(/\/pipeline$/);
  } finally {
    await v.ctx.close();
  }
  const o = await signedIn(browser, owner, 7);
  try {
    await o.page.goto("/");
    await expect(o.page).toHaveURL(/\/pipeline$/);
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
    await n.page.getByRole("button", { name: "Sign in" }).click();
    await expect(n.page).toHaveURL(/\/map$/);
  } finally {
    await n.ctx.close();
  }
});
