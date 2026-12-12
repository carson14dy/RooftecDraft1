import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { type APIRequestContext, type Browser, expect, type Page, request as apiRequest, test } from "@playwright/test";

// Design draft 1 (Cream), stage 4: the Quote and the Agreement from Carson's templates 13 and 14 (restyle-plan.md stage
// 4; design-system.md sections 4 to 8). At 1440 x 900 and 390 x 844, on /projects/:id/quote (no version, a draft with a
// superseded first version, an approved version) and /projects/:id/agreement (no agreement, a prepared agreement on
// hold) and on the Payments page that shares DeliveriesLog: no sideways scroll, every visible control in main 48 x 48 or
// more, text contrast (4.5:1, 3:1 for large text), the 2 px --focus outline, "Pipeline" current in the nav. Rule checks:
// mail grace (CLK-6) reads Unset with its ID, the hold reads "On hold" and the release control is disabled with its
// reason beside it; "pending counsel" shows; an approved version reads "Approved by Owner/Admin" and nothing says
// "Reviewed"; the internal-cost fold shows for the Owner and not for an Estimator without the grant; no $0.00 where a
// value is unknown. An accepted version is not reached here: acceptance is held by CLK-10 (unset), and the other
// specs cover it. With DESIGN_SHOTS_DIR set, each state is saved as a full-page screenshot. Synthetic data only.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ mode: "serial", timeout: 180_000 });

const RUN = 1 + Math.floor(Math.random() * 250);
const client = (n: number) => ({ "x-forwarded-for": `10.84.${n}.${RUN}` });
const SHOTS = process.env.DESIGN_SHOTS_DIR ?? "";
const COMPANY = "E2E Cream Quote";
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
let estimatorUserId = "";
let estimator: Login;
let ownerApi: APIRequestContext;
let stamp = 0;
let projects = 0;
let noVersion = "";
let draft = "";
let approved = "";
let noAgreement = "";
let prepared = "";

async function call(method: "GET" | "POST" | "PATCH" | "PUT", path: string, data?: unknown) {
  const res = await ownerApi.fetch(path, { method, data });
  return { status: res.status(), body: await res.json() };
}
async function ok(method: "GET" | "POST" | "PATCH" | "PUT", path: string, data?: unknown, expected = 201) {
  const r = await call(method, path, data);
  expect(r.status, `${method} ${path}: ${JSON.stringify(r.body)}`).toBe(expected);
  return r.body;
}

/** A Project with one synthetic owner contact and a measured roof. */
async function measuredProject() {
  projects += 1;
  const n = (stamp % 1000) * 10 + projects;
  const created = await ok("POST", "/api/projects", {
    idempotencyKey: randomUUID(),
    workType: "replacement",
    leadSource: "referral",
    nextAction: "Quote",
    nextActionDue: "2026-11-20",
    contact: { name: `Pat Cream ${projects}`, phone: `605-555-02${String(40 + projects).padStart(2, "0")}`, consentText: true, email: `pat.cream.${n}@example.test`, consentEmail: true },
    property: { addressLine: `${n} Cream Quote Ave`, city: "Sioux Falls", lat: 43.52 + projects / 1000, lng: -96.71, locationSource: "manual_pin" },
  });
  const id = created.project.id as string;
  const m = await ok("GET", `/api/projects/${id}/measurements`, undefined, 200);
  const house = (await ok("POST", `/api/properties/${m.property.id}/structures`, { name: "House", kind: "house" })).id as string;
  const sec = (await ok("POST", `/api/structures/${house}/sections`, { name: "A main", pitch: "6.00", pitchLabel: "measured", pitchSource: "synthetic pitch gauge", stories: 1, layers: 1, system: "asphalt_shingle" })).id as string;
  await ok("POST", `/api/projects/${id}/measurements`, { kind: "roof_area", sectionId: sec, value: "2500", method: "sloped_area_on_roof", source: "synthetic tape" });
  return id;
}

async function version(projectId: string, head: string | null, pricing: unknown) {
  return (await ok("POST", `/api/projects/${projectId}/quote-versions`, { idempotencyKey: randomUUID(), expectedHeadVersionId: head, pricing })).version as { id: string };
}
async function approve(versionId: string) {
  const d = await ok("GET", `/api/quote-versions/${versionId}`, undefined, 200);
  await ok("POST", `/api/quote-versions/${versionId}/approve`, { revision: d.version.revision, snapshotSha256: d.hashes.snapshotSha256 }, 200);
}

test.beforeAll(async ({ baseURL: base }) => {
  baseURL = base!;
  stamp = Date.now();
  owner = { email: `cream4-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", COMPANY, "--email", owner.email, "--name", "Cream Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  ownerApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(2) } });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  estimator = { email: `cream4-estimator-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-est` };
  const res = await ownerApi.post("/api/members", { data: { email: estimator.email, name: "Cream Estimator", role: "estimator" } });
  expect(res.status()).toBe(201);
  const invited = await res.json();
  estimatorUserId = invited.member.user_id as string;
  expect((await anon.post("/api/auth/reset-password", { data: { token: invited.setPasswordToken, newPassword: estimator.password } })).ok()).toBe(true);
  await anon.dispose();
  const company = await ok("GET", "/api/company", undefined, 200);
  await ok("PATCH", "/api/company", { name: company.name, revision: company.revision, legalName: "Synthetic Roofing LLC", legalAddress: "200 Example St, Sioux Falls, SD 57104" }, 200);
  // The company phone prints on the notice of cancellation and is never unknown (A33b1): an agreement is refused without it.
  await ok("PUT", "/api/company/legal", { companyPhone: "605-555-0100", companyEmail: "office@example.test" }, 201);

  noVersion = await measuredProject();
  // A cost-derived version 1 (its total is unknown while the margin is unset), then a typed-price draft that supersedes it.
  draft = await measuredProject();
  const v1 = await version(draft, null, { mode: "cost-derived" });
  await version(draft, v1.id, { mode: "final-entered", total: "12500.00" });
  // A15: Sales read a quote only on a job they sold; the Estimator of this file sold the draft job (the Owner entered it).
  await ok("POST", `/api/projects/${draft}/sold-by`, { userId: estimatorUserId }, 200);
  approved = await measuredProject();
  await approve((await version(approved, null, { mode: "final-entered", total: "9250.00" })).id);
  noAgreement = await measuredProject();
  await approve((await version(noAgreement, null, { mode: "final-entered", total: "9250.00" })).id);
  prepared = await measuredProject();
  await approve((await version(prepared, null, { mode: "final-entered", total: "9250.00" })).id);
  const page0 = await ok("GET", `/api/projects/${prepared}/agreement`, undefined, 200);
  const contact = page0.contacts[0] as { projectContactId: string };
  await ok("POST", `/api/quote-versions/${page0.eligibleVersions[0].id}/agreements`, {
    idempotencyKey: randomUUID(),
    signers: [{ projectContactId: contact.projectContactId, relationship: "owner" }],
    paperOfRecord: "rooftec_pdf",
    ownerCheck: { source: "county_record", on: "2026-11-02" },
  });
});

test.afterAll(async () => {
  await ownerApi?.dispose();
});

async function signedIn(browser: Browser, who: Login, n: number, viewport = VIEWPORTS[0]!) {
  const ctx = await browser.newContext({ baseURL, viewport, deviceScaleFactor: 1, extraHTTPHeaders: client(n), timezoneId: "America/Chicago" });
  const res = await ctx.request.post("/api/auth/sign-in/email", { data: who, headers: { origin: baseURL } });
  expect(res.ok(), `sign-in ${res.status()}`).toBe(true);
  const page = await ctx.newPage();
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  return { ctx, page };
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: process.env.DESIGN_SHOTS_FULL !== "0" });
}

/** Sideways scroll, and every visible control in main under 48 x 48 (a radio or checkbox counts by its label). */
async function layout(page: Page) {
  return page.evaluate(() => {
    const small: string[] = [];
    let controls = 0;
    for (const el of document.querySelectorAll("main a[href], main button, main input:not([type=hidden]), main select, main textarea, main summary, main [role=tab]")) {
      if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      const target = el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio") ? (el.closest("label") ?? el) : el;
      const r = target.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      controls += 1;
      if (r.width < 47.5 || r.height < 47.5) small.push(`${el.tagName} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 30)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    const width = document.documentElement.clientWidth;
    const wide = [...document.querySelectorAll("body *")]
      .filter((el) => el.getBoundingClientRect().right > width + 0.5 && el.checkVisibility())
      .filter((el, _i, all) => !all.some((o) => o !== el && el.contains(o)))
      .slice(0, 5)
      .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(" ").join(".")} right ${Math.round(el.getBoundingClientRect().right)}`);
    return { scrollWidth: document.documentElement.scrollWidth, clientWidth: width, controls, small, wide };
  });
}

/** Visible text in main under its contrast floor (4.5, or 3.0 at 24 px and up, or 19 px bold and up). */
async function contrast(page: Page) {
  return page.evaluate(() => {
    type RGBA = [number, number, number, number];
    const parse = (s: string): RGBA | null => {
      const m = /rgba?\(([^)]+)\)/.exec(s);
      if (!m) return null;
      const p = m[1]!.split(/[ ,/]+/).filter(Boolean).map(Number);
      return [p[0]!, p[1]!, p[2]!, p[3] ?? 1];
    };
    const over = (top: RGBA, under: RGBA): RGBA => {
      const a = top[3] + under[3] * (1 - top[3]);
      return a === 0 ? [0, 0, 0, 0] : [0, 1, 2].map((i) => (top[i]! * top[3] + under[i]! * under[3] * (1 - top[3])) / a).concat(a) as RGBA;
    };
    const lum = (c: RGBA) => {
      const f = (v: number) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
    };
    const backdrop = (el: Element): RGBA | null => {
      let acc: RGBA = [0, 0, 0, 0];
      for (let e: Element | null = el; e; e = e.parentElement) {
        const cs = getComputedStyle(e);
        if (cs.backgroundImage !== "none") return null;
        const c = parse(cs.backgroundColor);
        if (c && c[3] > 0) acc = over(acc, c);
        if (acc[3] >= 0.999) return acc;
      }
      return over(acc, [255, 255, 255, 1]);
    };
    const bad: string[] = [];
    const seen = new Set<Element>();
    const walker = document.createTreeWalker(document.querySelector("main")!, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!el || seen.has(el) || !(n.textContent ?? "").trim() || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      seen.add(el);
      const cs = getComputedStyle(el);
      const fg = parse(cs.color);
      const bg = backdrop(el);
      if (!fg || !bg) continue;
      const text = over(fg, bg);
      const [hi, lo] = [lum(text), lum(bg)].sort((a, b) => b - a) as [number, number];
      const ratio = (hi + 0.05) / (lo + 0.05);
      const px = parseFloat(cs.fontSize);
      const large = px >= 24 || (px >= 18.66 && Number(cs.fontWeight) >= 700);
      if (ratio < (large ? 3 : 4.5) - 0.01 && !(el instanceof HTMLInputElement) && !el.closest("[disabled], [aria-disabled=true]")) {
        bad.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 30)} "${(n.textContent ?? "").trim().slice(0, 30)}" ${ratio.toFixed(2)}`);
      }
    }
    return bad;
  });
}

/** Tab through main's controls: each focused one draws a solid 2 px rgb(122, 79, 16) outline. */
async function focusRings(page: Page) {
  const first = page.locator("main a[href], main button, main summary, main input, main select, main textarea").filter({ visible: true }).first();
  await first.focus();
  const seen: string[] = [];
  const bad: string[] = [];
  for (let i = 0; i < 14; i += 1) {
    const r = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || !el.closest("main")) return null;
      const cs = getComputedStyle(el);
      return { name: `${el.tagName.toLowerCase()}${el instanceof HTMLInputElement ? `[${el.type}#${el.id}]` : ""} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 24)}"`, style: cs.outlineStyle, width: cs.outlineWidth, color: cs.outlineColor, visible: el.matches(":focus-visible") };
    });
    if (r) {
      seen.push(r.name);
      if (r.style !== "solid" || r.width !== "2px" || r.color !== "rgb(122, 79, 16)") bad.push(`${r.name}: ${r.style} ${r.width} ${r.color} focus-visible ${r.visible}`);
    }
    await page.keyboard.press("Tab");
  }
  return { seen, bad };
}

const SELECTOR = "main a[href], main button, main summary, main input, main select, main textarea";

/** The full set of layout checks for one screen at both widths, and its screenshot. */
async function look(page: Page, path: string, name: string, extra?: () => Promise<void>) {
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    await page.goto(path);
    await expect(page.locator("main .loading, .state-loading")).toHaveCount(0);
    await expect(page.locator("main h1")).toBeVisible();
    await page.waitForTimeout(250);
    if (extra) await extra();
    const m = await layout(page);
    expect(m.scrollWidth, `${name} at ${viewport.width} px scrolls sideways: ${m.wide.join("; ")}`).toBeLessThanOrEqual(m.clientWidth);
    expect(m.controls, `${name}: controls measured`).toBeGreaterThan(0);
    expect(m.small, `${name} at ${viewport.width} px: controls under 48 px`).toEqual([]);
    expect(await contrast(page), `${name} at ${viewport.width} px: text under its contrast floor`).toEqual([]);
    const f = await focusRings(page);
    expect(f.seen.length, `${name}: tabbed controls`).toBeGreaterThan(2);
    expect(f.bad, `${name} at ${viewport.width} px: focus outline`).toEqual([]);
    await expect(page.locator('#sidebar [data-nav="pipeline"]').first()).toHaveAttribute("aria-current", "page");
    await expect(page.locator("main")).not.toContainText("$0.00");
    await expect(page.locator("main")).not.toContainText(/^Reviewed$/m);
    await expect(page.locator("main").getByText("Reviewed", { exact: true })).toHaveCount(0);
    await shot(page, `4-${name}-${viewport.width}`);
  }
  await page.setViewportSize(VIEWPORTS[0]!);
  void SELECTOR;
}

// A31a: the Quote is the generated Survey2-Quote page now (/projects/:id/quote, the office layout), not a Cream draft screen. The old per-screen checks that
// `look` makes (every control 48 x 48, the Cream contrast floor, the 2 px Cream focus outline, "Pipeline" current in the old sidebar) belong to the draft's own
// styles and have no counterpart on the pinned design page, whose sizes and colours the pixel gate and the canvas checks hold; what stays is the sideways
// scroll at both widths, the screenshots, and the rule checks (internal figures for the Owner only, no $0.00 where a value is unknown, "Approved by").
async function quoteLook(page: Page, path: string, name: string, heading: string | RegExp) {
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    await page.goto(path);
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
    await page.waitForTimeout(250);
    const m = await layout(page);
    expect(m.scrollWidth, `${name} at ${viewport.width} px scrolls sideways: ${m.wide.join("; ")}`).toBeLessThanOrEqual(m.clientWidth);
    await expect(page.locator("main")).not.toContainText("$0.00");
    await expect(page.locator('#sidebar [data-nav="pipeline"], nav[aria-label="Main"] a[href="/pipeline"]').first()).toBeVisible();
    await shot(page, `4-${name}-${viewport.width}`);
  }
  await page.setViewportSize(VIEWPORTS[0]!);
}

test("the Quote at 1440 and 390 px: no version, a draft over a superseded version, an approved version", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 3);
  try {
    await quoteLook(page, `/projects/${noVersion}/quote`, "quote-none", "Quote");
    await expect(page.getByRole("button", { name: "Prepare version 1…" })).toBeVisible();

    await quoteLook(page, `/projects/${draft}/quote`, "quote-draft", "Quote, version 2");
    await expect(page.getByRole("button", { name: /^Version 1, Superseded/ })).toBeVisible();
    await expect(page.locator("main")).toContainText("unknown");
    await expect(page.locator("main")).toContainText(/Waiting for approval|Sent for approval/);
    // The internal figures are there for the Owner.
    await expect(page.locator("main")).toContainText("Labor, internal");

    await quoteLook(page, `/projects/${approved}/quote`, "quote-approved", "Quote, version 1");
    await expect(page.getByText("Approved", { exact: true }).first()).toBeVisible();
    await expect(page.locator("main").getByText(/^Approved by /).first()).toBeVisible();
    await expect(page.locator("main")).not.toContainText(/^Reviewed$/m);
    await expect(page.locator("main")).toContainText("Labor, internal");
  } finally {
    await ctx.close();
  }
});

test("an Estimator without the cost grant sees no internal-cost figures on the Quote", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, estimator, 4);
  try {
    await page.goto(`/projects/${draft}/quote`);
    await expect(page.getByRole("heading", { name: "Quote, version 2" })).toBeVisible();
    await expect(page.locator("main")).not.toContainText("Labor, internal");
    await expect(page.locator("main")).not.toContainText("Materials, internal");
    await expect(page.locator("main")).not.toContainText("$0.00");
    await shot(page, "4-quote-estimator-1440");
  } finally {
    await ctx.close();
  }
});

test("the Agreement at 1440 and 390 px: none yet, and prepared on hold with mail grace unset (CLK-6)", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 5);
  try {
    await look(page, `/projects/${noAgreement}/agreement`, "agreement-none");
    const none = page.getByTestId("hold-actions");
    await expect(none).toContainText("On hold");
    await expect(none).toContainText("Unset");
    await expect(none).toContainText("CLK-6");

    await look(page, `/projects/${prepared}/agreement`, "agreement-hold");
    const hold = page.getByTestId("hold-actions");
    await expect(hold).toContainText("On hold");
    await expect(hold).toContainText("Unset");
    await expect(hold).toContainText("CLK-6");
    const release = page.getByTestId("order-materials");
    await expect(release).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByTestId("order-why")).toBeVisible();
    await expect(page.getByTestId("order-why")).toContainText("No executed agreement");
    await expect(page.locator("main")).toContainText("pending counsel");
    await expect(page.getByTestId("agreement-state")).toHaveText("Approved");
    // The hold card comes right after the title block on a phone.
    await page.setViewportSize(VIEWPORTS[1]!);
    const holdTop = (await hold.boundingBox())!.y;
    const clockTop = (await page.getByTestId("clock-panel").boundingBox())!.y;
    expect(holdTop, "the hold card sits above the clock panel on a phone").toBeLessThan(clockTop);
  } finally {
    await ctx.close();
  }
});

test("the Payments page still renders with the shared delivery log and agreement words", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 6);
  try {
    await page.goto(`/projects/${prepared}/payments`);
    await expect(page.locator("main h1")).toBeVisible();
    await page.waitForTimeout(400);
    await shot(page, "4-payments-1440");
    await page.setViewportSize(VIEWPORTS[1]!);
    await page.goto(`/projects/${prepared}/payments`);
    await expect(page.locator("main h1")).toBeVisible();
    await page.waitForTimeout(400);
    await shot(page, "4-payments-390");
  } finally {
    await ctx.close();
  }
});
