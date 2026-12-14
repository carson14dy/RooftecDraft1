import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { type APIRequestContext, type Browser, expect, type Page, request as apiRequest, test } from "@playwright/test";

import { clientFor } from "./addresses";

// Design draft 1 (Cream), stage 5: the Crew view (template 19) and the project's crew panel. As Crew at 1440 x 900,
// 390 x 844 and 320 x 568, on /crew with no job, a job list, a job picked, photos queued offline, uploading, synced and
// failed: no sideways scroll, every visible control 48 x 48 or more, text contrast 4.5:1 (3:1 for large text), the 2 px
// focus outline, and no money on the page (no "$", no price, cost or balance). The rail has its four items at 1440; Crew
// on /map lands on /crew; the Owner's crew panel on the property page draws no "Open crew view" (2026-12-14). With DESIGN_SHOTS_DIR set,
// each state is saved as a full-page screenshot. Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ mode: "serial" });

const client = clientFor("design-cream-5");
const SHOTS = process.env.DESIGN_SHOTS_DIR ?? "";
const COMPANY = "E2E Cream Crew";
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
  { width: 320, height: 568 },
];

interface Login {
  email: string;
  password: string;
  userId?: string;
}
let baseURL = "";
let owner: Login;
let crew: Login;
let idle: Login; // a crew member with no job
let ownerApi: APIRequestContext;
let propertyId = "";
const projectIds: string[] = [];
let stamp = 0;

async function newProject(label: string) {
  const created = await ownerApi.post("/api/projects", {
    data: {
      idempotencyKey: randomUUID(),
      workType: "replacement",
      leadSource: "referral",
      nextAction: "Tear-off",
      nextActionDue: "2026-11-20",
      property: {
        addressLine: `${label} ${Math.floor(Math.random() * 9000) + 100} Crew Ct`,
        city: "Sioux Falls",
        lat: 43.5512,
        lng: -96.7312,
        locationSource: "manual_pin",
      },
    },
  });
  expect(created.ok()).toBe(true);
  const body = await created.json();
  return {
    id: body.project.id as string,
    address: `${label}`,
    property: (body.project.property_id ?? body.property?.id) as string,
  };
}

test.beforeAll(async ({ baseURL: base }) => {
  baseURL = base!;
  stamp = Date.now();
  owner = {
    email: `cream5-owner-${stamp}@rooftec.test`,
    password: `E2e-${randomUUID().slice(0, 8)}-pass`,
  };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", COMPANY, "--email", owner.email, "--name", "Cream Five Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({
    baseURL,
    extraHTTPHeaders: { origin: baseURL, ...client(1) },
  });
  expect(
    (
      await anon.post("/api/auth/reset-password", {
        data: {
          token: out.trim().split("\n").at(-1)!,
          newPassword: owner.password,
        },
      })
    ).ok(),
  ).toBe(true);
  ownerApi = await apiRequest.newContext({
    baseURL,
    extraHTTPHeaders: { origin: baseURL, ...client(2) },
  });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);

  const invite = async (name: string, tag: string): Promise<Login> => {
    const who: Login = {
      email: `cream5-${tag}-${stamp}@rooftec.test`,
      password: `E2e-${randomUUID().slice(0, 8)}-crew`,
    };
    const res = await (
      await ownerApi.post("/api/members", {
        data: { email: who.email, name, role: "crew" },
      })
    ).json();
    expect(
      (
        await anon.post("/api/auth/reset-password", {
          data: { token: res.setPasswordToken, newPassword: who.password },
        })
      ).ok(),
    ).toBe(true);
    who.userId = res.member.user_id;
    return who;
  };
  crew = await invite("Cream Five Crew", "crew");
  idle = await invite("Cream Five Idle", "idle");
  await anon.dispose();

  for (const label of ["Alpha", "Bravo"]) {
    const p = await newProject(label);
    projectIds.push(p.id);
    propertyId = p.property;
    expect(
      (
        await ownerApi.post(`/api/projects/${p.id}/crew`, {
          data: { userId: crew.userId },
        })
      ).status(),
    ).toBe(201);
  }
});

test.afterAll(async () => {
  await ownerApi?.dispose();
});

async function signedIn(browser: Browser, who: Login, n: number, viewport = VIEWPORTS[0]!) {
  const ctx = await browser.newContext({
    baseURL,
    viewport,
    deviceScaleFactor: 1,
    serviceWorkers: "block",
    extraHTTPHeaders: client(n),
  });
  const res = await ctx.request.post("/api/auth/sign-in/email", {
    data: who,
    headers: { origin: baseURL },
  });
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
        // the hidden file input is opened by the "Capture photo" button; it is not a target
        if (el.getAttribute("aria-hidden") === "true") continue;
        const target = el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio") ? (el.closest("label") ?? el) : el;
        const r = target.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        controls += 1;
        if (r.width < 47.5 || r.height < 47.5)
          small.push(
            `${el.tagName} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 30)}" ${Math.round(r.width)}x${Math.round(r.height)}`,
          );
      }
    }
    const width = document.documentElement.clientWidth;
    const wide = [...document.querySelectorAll("body *")]
      .filter((el) => el.getBoundingClientRect().right > width + 0.5 && el.checkVisibility())
      .filter((el, _i, all) => !all.some((o) => o !== el && el.contains(o)))
      .slice(0, 5)
      .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(" ").join(".")} right ${Math.round(el.getBoundingClientRect().right)}`);
    return {
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: width,
      controls,
      small,
      wide,
    };
  }, scope);
}

/** Text contrast over every visible text node: 4.5:1, or 3:1 at 24 px and up (19 px bold). Offenders listed. */
async function contrast(page: Page) {
  return page.evaluate(() => {
    const parse = (c: string) => {
      const m = c.match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const [r, g, b, a] = m[1]!
        .split(/[ ,/]+/)
        .filter(Boolean)
        .map(Number);
      return { r: r!, g: g!, b: b!, a: a ?? 1 };
    };
    const lum = ({ r, g, b }: { r: number; g: number; b: number }) => {
      const f = (v: number) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const backdrop = (el: Element) => {
      for (let e: Element | null = el; e; e = e.parentElement) {
        const c = parse(getComputedStyle(e).backgroundColor);
        if (c && c.a > 0.5) return c;
      }
      return { r: 255, g: 255, b: 255, a: 1 };
    };
    const bad: string[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = (n.textContent ?? "").trim();
      const el = n.parentElement;
      if (!text || !el || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      if (el.closest(".visually-hidden, option, script, style")) continue;
      const cs = getComputedStyle(el);
      const fg = parse(cs.color);
      if (!fg) continue;
      const bg = backdrop(el);
      const mixed = {
        r: fg.r * fg.a + bg.r * (1 - fg.a),
        g: fg.g * fg.a + bg.g * (1 - fg.a),
        b: fg.b * fg.a + bg.b * (1 - fg.a),
      };
      const [l1, l2] = [lum(mixed), lum(bg)];
      const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      const size = parseFloat(cs.fontSize);
      const large = size >= 24 || (size >= 18.66 && Number(cs.fontWeight) >= 700);
      if (ratio < (large ? 3 : 4.5)) bad.push(`"${text.slice(0, 30)}" ${ratio.toFixed(2)}:1 (${cs.color} on rgb(${bg.r}, ${bg.g}, ${bg.b}))`);
    }
    return bad;
  });
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: process.env.DESIGN_SHOTS_FULL !== "0" });
}

/** Crew sees no money: no "$", and no price, cost or balance word, anywhere on the page. */
async function noMoney(page: Page, where: string) {
  const text = await page.evaluate(() => document.body.innerText);
  expect(text, `${where}: a dollar sign on the crew page`).not.toContain("$");
  expect(text, `${where}: a money word on the crew page`).not.toMatch(/price|cost|balance/i);
}

/** Every check that applies to a settled crew state. */
async function check(page: Page, name: string, width: number, shotName: string) {
  await page.waitForTimeout(200);
  const m = await layout(page, "body");
  expect(m.scrollWidth, `${name} at ${width} px scrolls sideways: ${m.wide.join("; ")}`).toBeLessThanOrEqual(m.clientWidth);
  expect(m.controls, `${name} at ${width}: controls measured`).toBeGreaterThan(0);
  expect(m.small, `${name} at ${width} px: controls under 48 px`).toEqual([]);
  expect(await contrast(page), `${name} at ${width} px: text under its contrast floor`).toEqual([]);
  await noMoney(page, `${name} at ${width}`);
  await shot(page, `5-crew-${shotName}-${width}`);
}

/** Real JPEGs drawn in the browser; none of them a real photo. */
async function drawnJpegs(page: Page, count: number, prefix: string) {
  const encoded = await page.evaluate(
    async ({ count, prefix }) => {
      const out: string[] = [];
      for (let i = 0; i < count; i++) {
        const canvas = document.createElement("canvas");
        canvas.width = 640;
        canvas.height = 480;
        const g = canvas.getContext("2d")!;
        g.fillStyle = `hsl(${(i * 37) % 360} 25% 45%)`;
        g.fillRect(0, 0, 640, 480);
        g.fillStyle = "#fff";
        g.font = "40px sans-serif";
        g.fillText(`${prefix} ${i + 1}`, 60, 250);
        const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), "image/jpeg", 0.85));
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let s = "";
        for (const b of bytes) s += String.fromCharCode(b);
        out.push(btoa(s));
      }
      return out;
    },
    { count, prefix },
  );
  return encoded.map((b, i) => ({
    name: `${prefix.toLowerCase().replace(/\s+/g, "-")}-${i + 1}.jpg`,
    mimeType: "image/jpeg",
    buffer: Buffer.from(b, "base64"),
  }));
}

for (const [i, viewport] of VIEWPORTS.entries()) {
  test(`the crew page at ${viewport.width} px: every state holds, and shows no money`, async ({ browser }) => {
    test.setTimeout(150_000);
    const w = viewport.width;

    // A crew member with no job.
    {
      const { ctx, page } = await signedIn(browser, idle, 10 + i, viewport);
      try {
        await page.goto("/crew");
        await expect(page.getByText("No jobs assigned")).toBeVisible();
        await check(page, "no job assigned", w, "nojobs");
      } finally {
        await ctx.close();
      }
    }

    // A crew member with two jobs, and one assigned for the failed-upload step.
    const extra = await newProject(`Charlie${w}`);
    expect(
      (
        await ownerApi.post(`/api/projects/${extra.id}/crew`, {
          data: { userId: crew.userId },
        })
      ).status(),
    ).toBe(201);
    const { ctx, page } = await signedIn(browser, crew, 20 + i, viewport);
    try {
      await page.goto("/crew");
      await expect(page.getByRole("heading", { name: "Your jobs" })).toBeVisible();
      await expect(page.getByText("Opening today's jobs")).toHaveCount(0);
      await check(page, "job list", w, "list");

      // A job picked: the list's selected card (aria-current) at 860 px and wider; the job on a phone.
      await page.getByRole("button", { name: /Alpha/ }).click();
      await expect(page.getByRole("heading", { level: 1, name: /Alpha/ })).toBeVisible();
      if (w >= 860) await expect(page.getByRole("button", { name: /Alpha/ })).toHaveAttribute("aria-current", "true");
      await check(page, "a job picked", w, "job");

      // Photos queued with no connection: the words say queued on this device, never sent.
      const files = await drawnJpegs(page, 3, "Before work");
      await ctx.setOffline(true);
      await page.locator("#take-photo").setInputFiles(files);
      await expect(page.getByTestId("count-queued")).toContainText("3");
      await expect(page.getByTestId("net")).toContainText("Offline · 3 waiting");
      await expect(page.getByTestId("offline-notice")).toContainText("queued on this device");
      expect(await page.evaluate(() => document.body.innerText)).not.toMatch(/\bsent\b/i);
      await check(page, "offline, photos queued", w, "offline-queued");

      // The connection returns, but the upload is held: one photo shows as uploading.
      await ctx.setOffline(false);
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => (release = resolve));
      await page.route("**/api/photos/*/content", async (route) => {
        await gate;
        await route.continue();
      });
      await page.getByRole("button", { name: "Upload now" }).click();
      await expect(page.locator('[data-testid="shot"][data-state="uploading"]').first()).toBeVisible({ timeout: 20_000 });
      await check(page, "uploading", w, "uploading");
      release();
      await expect(page.getByTestId("count-synced")).toContainText("3", {
        timeout: 60_000,
      });
      await expect(page.getByText("Synced, waiting for backup").first()).toBeVisible();
      await check(page, "synced", w, "synced");
      await page.unroute("**/api/photos/*/content");

      // Failed: access to Charlie ends, then a photo for it cannot upload and is kept on the phone.
      await page.goto(`/crew`);
      await page.getByRole("button", { name: new RegExp(`Charlie${w}`) }).click();
      await expect(
        page.getByRole("heading", {
          level: 1,
          name: new RegExp(`Charlie${w}`),
        }),
      ).toBeVisible();
      expect((await ownerApi.delete(`/api/projects/${extra.id}/crew/${encodeURIComponent(crew.userId!)}`)).ok()).toBe(true);
      const [file] = await drawnJpegs(page, 1, "Finished roof");
      await page.getByLabel("Stage for the next photo").selectOption("finished_cleanup");
      // The stage select is never clipped: on the narrowest phones the photo bar wraps to two rows (final check, 2026-11-08).
      const stageBox = await page.getByLabel("Stage for the next photo").boundingBox();
      expect(stageBox?.width ?? 0, `stage select width at ${w}`).toBeGreaterThanOrEqual(w <= 360 ? 240 : 140);
      await page.locator("#take-photo").setInputFiles(file!);
      await expect(page.getByTestId("count-failed")).toContainText("1", {
        timeout: 30_000,
      });
      await expect(page.getByText("Kept on this phone")).toBeVisible();
      await expect(page.getByRole("button", { name: "Retry" }).first()).toBeVisible();
      await check(page, "failed, kept on this phone", w, "failed");

      // The focus outline: 2 px solid ochre ink on the controls reached by Tab.
      await page.goto("/crew");
      await expect(page.getByRole("heading", { name: "Your jobs" })).toBeVisible();
      const seen: string[] = [];
      for (let t = 0; t < 8; t++) {
        await page.keyboard.press("Tab");
        const o = await page.evaluate(() => {
          const el = document.activeElement;
          if (!el || el === document.body) return null;
          const cs = getComputedStyle(el);
          return {
            tag: el.tagName,
            name: (el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 24),
            style: cs.outlineStyle,
            width: cs.outlineWidth,
            color: cs.outlineColor,
          };
        });
        if (!o) continue;
        seen.push(`${o.tag} ${o.name}`);
        expect(o, `focus outline on ${o.tag} "${o.name}" at ${w} px`).toMatchObject({
          style: "solid",
          width: "2px",
          color: "rgb(122, 79, 16)",
        });
      }
      expect(seen.length, "Tab reached controls").toBeGreaterThan(0);
    } finally {
      await ctx.close();
    }
  });
}

test("the rail at 1440 px has Assigned jobs, Photos, Sync status and Sign out, and the header names the company", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, crew, 30, VIEWPORTS[0]);
  try {
    await page.goto("/crew");
    await expect(page.getByRole("heading", { name: "Your jobs" })).toBeVisible();
    const rail = page.getByRole("navigation", { name: "Crew" });
    await expect(rail).toBeVisible();
    await expect(rail.getByRole("link", { name: "Assigned jobs" })).toHaveAttribute("href", "#jobs");
    await expect(rail.getByRole("link", { name: "Photos" })).toBeVisible();
    await expect(rail.getByRole("link", { name: "Sync status" })).toHaveAttribute("href", "#sync");
    await expect(rail.getByRole("button", { name: "Sign out" })).toBeVisible();
    await expect(rail.getByRole("link").or(rail.getByRole("button"))).toHaveCount(4);
    // the rail's logo keeps its natural ratio (it is not stretched by the flex column), and no in-page anchor claims to be the page
    const ratio = await rail.locator(".crew-logo").evaluate((el: HTMLImageElement) => {
      const b = el.getBoundingClientRect();
      return (b.width / b.height) / (el.naturalWidth / el.naturalHeight);
    });
    expect(Math.abs(ratio - 1)).toBeLessThan(0.02);
    await expect(rail.locator('a[aria-current="page"]')).toHaveCount(0);
    await expect(page.locator(".crew-company")).toHaveText(COMPANY);
    await expect(page.locator(".crew-pill")).toHaveText("Crew view");
    await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
    for (const name of ["+ Project", "Pipeline", "Settings"]) await expect(page.getByRole("link", { name })).toHaveCount(0);
    await rail.getByRole("link", { name: "Sync status" }).click();
    await expect(page).toHaveURL(/#sync$/);
  } finally {
    await ctx.close();
  }
});

test("Crew on /planned/aerial lands on /crew, with no office controls", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, crew, 31, VIEWPORTS[1]);
  try {
    await page.goto("/planned/aerial");
    await expect(page).toHaveURL(/\/crew$/);
    await expect(page.locator(".crew-app")).toBeVisible();
    await expect(page.getByRole("link", { name: "+ Project" })).toHaveCount(0);
    await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});

for (const viewport of VIEWPORTS.slice(0, 2)) {
  test(`the project's crew panel at ${viewport.width} px: a card, and no "Open crew view" for the Owner (2026-12-14)`, async ({ browser }) => {
    const { ctx, page } = await signedIn(browser, owner, viewport.width === 1440 ? 41 : 42, viewport);
    try {
      await page.goto(`/properties/${propertyId}`);
      const panel = page.locator(".project-crew").first();
      await expect(panel).toBeVisible({ timeout: 20_000 });
      // Carson, 2026-12-14: the Owner is not sent to the old crew phone, so the link is not drawn.
      await expect(panel.getByRole("link", { name: /Open crew view/ })).toHaveCount(0);
      await expect(panel.getByText("Cream Five Crew")).toBeVisible();
      await page.waitForTimeout(200);
      const m = await layout(page, ".project-crew");
      expect(m.scrollWidth, `property page at ${viewport.width} px scrolls sideways: ${m.wide.join("; ")}`).toBeLessThanOrEqual(m.clientWidth);
      expect(m.small, `crew panel at ${viewport.width} px: controls under 48 px`).toEqual([]);
      await panel.scrollIntoViewIfNeeded();
      await shot(page, `5-projectcrew-${viewport.width}`);
    } finally {
      await ctx.close();
    }
  });
}
