import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { type Browser, expect, type Page, request as apiRequest, test } from "@playwright/test";

// Design draft 1 (Cream), review fixes R4: the crew page (F5 logo ratio, F22 no aria-current on in-page anchors, F31 the
// primary button reads "Capture photo"), the customer link /l (F7 consent above the documents and the locked buttons,
// F16 two columns from 861 px, F23 one h1 on the failure state, F29 the loading StatePanel) and the map card (F25 the
// source-down actions stay inside the card at 320 x 568, F12 attribution at the type floor). The link API is mocked as
// in design-cream-6.spec.ts. With DESIGN_SHOTS_DIR set, states are saved as screenshots. Synthetic data only.
// Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

const RUN = randomBytes(1)[0]! % 200;
const client = (n: number) => ({ "x-forwarded-for": `10.94.${n}.${RUN}` });
const SHOTS = process.env.DESIGN_SHOTS_DIR ?? "";
const TOKEN = "CREAMTOKEN_aaaaaaaaaaaaaaaaaaaa1111";
const SHA = "0123456789abcdef".repeat(4);

interface Login {
  email: string;
  password: string;
  userId?: string;
}
let baseURL = "";
let owner: Login;
let crew: Login;

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: process.env.DESIGN_SHOTS_FULL !== "0" });
}

test.beforeAll(async ({ baseURL: base }) => {
  baseURL = base!;
  const stamp = Date.now();
  owner = { email: `r4-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E Cream R4", "--email", owner.email, "--name", "R4 Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  const api = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(2) } });
  expect((await api.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  crew = { email: `r4-crew-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-crew` };
  const res = await (await api.post("/api/members", { data: { email: crew.email, name: "R4 Crew", role: "crew" } })).json();
  expect((await anon.post("/api/auth/reset-password", { data: { token: res.setPasswordToken, newPassword: crew.password } })).ok()).toBe(true);
  crew.userId = res.member.user_id;
  const created = await api.post("/api/projects", {
    data: {
      idempotencyKey: randomUUID(),
      workType: "replacement",
      leadSource: "referral",
      nextAction: "Tear-off",
      nextActionDue: "2026-11-20",
      property: { addressLine: "Alpha 321 Crew Ct", city: "Sioux Falls", lat: 43.5512, lng: -96.7312, locationSource: "manual_pin" },
    },
  });
  expect(created.ok()).toBe(true);
  const id = (await created.json()).project.id as string;
  expect((await api.post(`/api/projects/${id}/crew`, { data: { userId: crew.userId } })).status()).toBe(201);
  await api.dispose();
  await anon.dispose();
});

async function signedIn(browser: Browser, who: Login, n: number, viewport: { width: number; height: number }) {
  const ctx = await browser.newContext({ baseURL, viewport, deviceScaleFactor: 1, serviceWorkers: "block", extraHTTPHeaders: client(n) });
  const res = await ctx.request.post("/api/auth/sign-in/email", { data: who, headers: { origin: baseURL } });
  expect(res.ok(), `sign-in ${res.status()}`).toBe(true);
  const page = await ctx.newPage();
  return { ctx, page };
}

test("crew: the logo keeps its ratio, the rail has no aria-current, the button reads Capture photo", async ({ browser }) => {
  test.setTimeout(120_000);
  let n = 10;
  for (const width of [1440, 860, 390]) {
    const { ctx, page } = await signedIn(browser, crew, n++, { width, height: 900 });
    try {
      await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
      await page.goto("/crew");
      // one assigned job opens by itself
      await expect(page.getByRole("heading", { level: 1, name: /Alpha/ })).toBeVisible();
      const logo = width >= 860 ? page.locator(".crew-logo") : page.locator(".crew-bar img");
      await expect(logo).toBeVisible();
      await expect.poll(() => logo.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
      const r = await logo.evaluate((el: HTMLImageElement) => {
        const b = el.getBoundingClientRect();
        return { rendered: b.width / b.height, natural: el.naturalWidth / el.naturalHeight };
      });
      expect(Math.abs(r.rendered / r.natural - 1), `logo ${JSON.stringify(r)} at ${width}`).toBeLessThan(0.02);
      if (width >= 860) await expect(page.locator('.crew-rail a[aria-current="page"]')).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Capture photo" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Take photo" })).toHaveCount(0);
      await shot(page, `R4-crew-${width}`);
    } finally {
      await ctx.close();
    }
  }
});

// ---- the customer link, mocked ----
type Kind = { kind: string; title: string };
function linkData(consented: boolean) {
  const files: Kind[] = [{ kind: "contract", title: "Roof replacement agreement" }, { kind: "notice", title: "Notice of cancellation" }];
  return {
    purpose: "review_and_sign",
    simulated: true,
    contractor: { legalName: "Synthetic Roofing LLC", address: "200 Example St, Sioux Falls, SD 57104", cityLicenseNo: "not set", exciseLicenseNo: "not set" },
    property: "123 Example Ave, Sioux Falls",
    files: files.map((f, i) => ({ ...f, sha256: i === 0 ? SHA : String(i).repeat(64) })),
    expires: { day: "2026-12-01", text: "This link works until the end of 2026-12-01" },
    consented,
    wording: "pending counsel",
    signed: null,
  };
}
async function mock(page: Page, opts: { fail?: { status: number; error: string }; delayMs?: number } = {}) {
  const s = { consented: false };
  await page.route("**/api/public/link**", async (route) => {
    const req = route.request();
    const json = (data: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", headers: { "cache-control": "no-store" }, body: JSON.stringify(data) });
    if (opts.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs));
    if (opts.fail) return json({ error: opts.fail.error }, opts.fail.status);
    if (req.method() === "GET") return json(linkData(s.consented));
    if (new URL(req.url()).pathname.endsWith("/consent")) {
      s.consented = true;
      return json({ ok: true });
    }
    return json({ error: "link_unavailable" }, 404);
  });
}

test("link: consent comes before the documents, the locked buttons are secondary and explained", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, baseURL });
  try {
    const page = await ctx.newPage();
    await mock(page);
    await page.goto(`/l#t=${TOKEN}`);
    await expect(page.getByTestId("consent")).toBeVisible();
    // source order: the consent heading precedes the documents heading
    const order = await page.evaluate(() => {
      const a = document.getElementById("consent-h")!;
      const b = document.getElementById("files-h")!;
      return !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    expect(order, "consent before documents in the markup").toBe(true);
    const buttons = page.getByRole("button", { name: "View PDF" });
    await expect(buttons).toHaveCount(2);
    for (let i = 0; i < 2; i++) {
      const b = buttons.nth(i);
      await expect(b).toHaveAttribute("aria-disabled", "true");
      expect(await b.evaluate((el) => el.classList.contains("primary"))).toBe(false);
      const id = await b.getAttribute("aria-describedby");
      expect(id).toBeTruthy();
      await expect(page.locator(`#${id}`)).toBeVisible();
      await expect(page.locator(`#${id}`)).toHaveText("Agree to electronic records above to open the documents.");
    }
    // F16: two columns from 861 px, the documents on the left, consent on the right
    const box = async (sel: string) => (await page.locator(sel).boundingBox())!;
    const docs = await box('section[aria-labelledby="files-h"]');
    const cons = await box('section[aria-labelledby="consent-h"]');
    expect(cons.x, "consent card right of the documents card").toBeGreaterThan(docs.x + docs.width - 2);
    await shot(page, "R4-link-before-consent-1440");
    await page.getByTestId("consent").click();
    await expect(page.getByRole("form", { name: "Type your name" })).toBeVisible();
    await expect(page.getByText("Agree to electronic records above to open the documents.")).toHaveCount(0);
    const b0 = page.getByRole("button", { name: "View PDF" }).first();
    expect(await b0.evaluate((el) => el.classList.contains("primary"))).toBe(true);
    const form = await box('form[aria-label="Type your name"]');
    const docs2 = await box('section[aria-labelledby="files-h"]');
    expect(form.x).toBeGreaterThan(docs2.x + docs2.width - 2);
    await shot(page, "R4-link-typed-name-1440");
    // below 861 px: one column
    await page.setViewportSize({ width: 860, height: 900 });
    const d3 = await box('section[aria-labelledby="files-h"]');
    const f3 = await box('form[aria-label="Type your name"]');
    expect(Math.abs(f3.x - d3.x)).toBeLessThan(2);
  } finally {
    await ctx.close();
  }
});

test("link: the failure state has one h1; the loading state is a StatePanel", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL });
  try {
    let page = await ctx.newPage();
    await mock(page, { fail: { status: 410, error: "link_expired" } });
    await page.goto(`/l#t=${TOKEN}`);
    await expect(page.getByTestId("link-failure")).toBeVisible();
    await expect(page.locator("main h1")).toHaveCount(1);
    await expect(page.locator("main h1")).toHaveText("Your documents");
    await shot(page, "R4-link-failure-390");
    page = await ctx.newPage();
    await page.goto("/l");
    await expect(page.getByTestId("link-failure")).toBeVisible();
    await expect(page.locator("h1")).toHaveCount(1);
    page = await ctx.newPage();
    await mock(page, { delayMs: 1500 });
    await page.goto(`/l#t=${TOKEN}`);
    await expect(page.locator('main .state-panel[data-state="loading"]')).toContainText("Opening your documents.");
    await shot(page, "R4-link-loading-390");
    await expect(page.getByTestId("consent")).toBeVisible();
  } finally {
    await ctx.close();
  }
});

// ---- the map card ----
test("map: the source-down actions stay inside the card at 320 x 568; attribution at the type floor", async ({ browser }) => {
  for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    const { ctx, page } = await signedIn(browser, owner, 30 + viewport.width % 7, viewport);
    try {
      await page.route("https://tiles.openfreemap.org/planet", (r) => r.abort()); // the built-in style's tile source (its TileJSON) cannot be reached
      await page.route("https://tiles.openfreemap.org/planet/**", (r) => r.abort());
      await page.goto("/map");
      const card = page.locator(".map-card");
      await expect(card.locator(".map-down")).toBeVisible({ timeout: 20000 });
      const c = (await card.boundingBox())!;
      for (const [role, name] of [["button", "Retry"], ["button", "Use property list"]] as const) {
        const el = card.getByRole(role, { name });
        await expect(el).toBeVisible();
        const b = (await el.boundingBox())!;
        expect(b.y, `${name} top at ${viewport.width}`).toBeGreaterThanOrEqual(c.y - 0.5);
        expect(b.y + b.height, `${name} bottom (${b.y + b.height}) inside the card bottom (${c.y + c.height}) at ${viewport.width}`).toBeLessThanOrEqual(c.y + c.height + 0.5);
      }
      const sw = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
      expect(sw[0]).toBeLessThanOrEqual(sw[1]!);
      await shot(page, `R4-map-down-${viewport.width}`);
      // attribution text is at the 13 px floor
      const size = await page.evaluate(() => {
        const host = document.querySelector(".map-card .maplibregl-ctrl-bottom-right") ?? document.querySelector(".map-card")!;
        const d = document.createElement("div");
        d.className = "maplibregl-ctrl maplibregl-ctrl-attrib";
        d.innerHTML = '<a href="#">x</a>';
        host.appendChild(d);
        const out = [getComputedStyle(d).fontSize, getComputedStyle(d.querySelector("a")!).fontSize];
        d.remove();
        return out;
      });
      expect(size).toEqual(["13px", "13px"]);
    } finally {
      await ctx.close();
    }
  }
});
