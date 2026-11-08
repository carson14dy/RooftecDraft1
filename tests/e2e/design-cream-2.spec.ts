import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { type Browser, expect, type Page, request as apiRequest, test } from "@playwright/test";

// Design draft 1 (Cream), stage 2: the Maps page and the property record (templates 3 and 4; restyle-plan.md stage 2).
// At 1440 x 900 and 390 x 844: no sideways scroll, every visible control in main 48 x 48 or more, text contrast
// (4.5:1; 3:1 for large text), the 2 px focus outline in --focus, and Maps current in the sidebar. Rule checks: roof
// age is "Unknown" with its reason and never a made-up year; no "Satellite", "Example property" or template company
// name; the source-down panel and the hint line. With DESIGN_SHOTS_DIR set, each state is saved as a full-page
// screenshot. Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

const RUN = randomBytes(1)[0]! % 200;
const client = (n: number) => ({ "x-forwarded-for": `10.82.${n}.${RUN}` });
const SHOTS = process.env.DESIGN_SHOTS_DIR ?? "";
const COMPANY = "E2E Cream Maps";
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
];
// The street style is built into the app (app/map/); only its tile source's TileJSON, tiles, sprites and fonts go to the
// network. "Source down" is that TileJSON failing (blocked, offline, or the server erroring).
const TILEJSON = { tilejson: "2.2.0", tiles: ["https://tiles.openfreemap.org/planet/{z}/{x}/{y}.pbf"], minzoom: 0, maxzoom: 14 };

interface Login {
  email: string;
  password: string;
}
let baseURL = "";
let owner: Login;
let withHistory = "";
let bare = "";
let addressA = "";
let addressB = "";

test.beforeAll(async ({ baseURL: base }) => {
  baseURL = base!;
  const stamp = Date.now();
  owner = { email: `maps-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", COMPANY, "--email", owner.email, "--name", "Maps Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  await anon.dispose();
  const api = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(2) } });
  expect((await api.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  const make = async (addressLine: string, lat: number, lng: number) => {
    const res = await api.post("/api/projects", {
      data: {
        idempotencyKey: randomUUID(),
        workType: "replacement",
        leadSource: "referral",
        nextAction: "Inspect",
        nextActionDue: "2026-11-20",
        property: { addressLine, city: "Sioux Falls", lat, lng, locationSource: "manual_pin" },
      },
    });
    expect(res.ok()).toBe(true);
    return (await res.json()).project.property_id as string;
  };
  addressA = `${stamp % 10000} Maple Test Ave`;
  addressB = `${(stamp + 1) % 10000} Oak Test Dr`;
  withHistory = await make(addressA, 43.5512, -96.7312);
  bare = await make(addressB, 43.5412, -96.7012);
  // one roof history entry with two sources that disagree, and one with a single source
  const entry = await api.post(`/api/properties/${withHistory}/history`, {
    data: { year: "2009", work: "Reroof", detail: "Entered by the contractor", source: { kind: "Homeowner statement", givenBy: "Owner", claim: "Replaced in 2009" } },
  });
  expect(entry.ok(), `history ${entry.status()}`).toBe(true);
  const entryId = (await entry.json()).id ?? (await entry.json()).entry?.id;
  if (entryId) {
    const more = await api.post(`/api/history/${entryId}/sources`, { data: { kind: "Rooftec inspection", givenBy: "Maps Owner", claim: "Looks older" } });
    expect(more.ok(), `source ${more.status()}`).toBe(true);
  }
  expect((await api.post(`/api/properties/${withHistory}/history`, { data: { year: "2015", work: "Prior roof work reported", source: { kind: "Manual entry", givenBy: "Maps Owner" } } })).ok()).toBe(true);
  await api.dispose();
});

async function signedIn(browser: Browser, n: number, viewport = VIEWPORTS[0]!, style: "ok" | "fail" | "error" = "ok") {
  const ctx = await browser.newContext({ baseURL, viewport, deviceScaleFactor: 1, extraHTTPHeaders: client(n) });
  const res = await ctx.request.post("/api/auth/sign-in/email", { data: owner, headers: { origin: baseURL } });
  expect(res.ok(), `sign-in ${res.status()}`).toBe(true);
  const page = await ctx.newPage();
  await routeTiles(page, style);
  return { ctx, page };
}

async function routeTiles(page: Page, style: "ok" | "fail" | "error") {
  for (const pattern of ["https://tiles.openfreemap.org/planet", "https://tiles.openfreemap.org/planet/**", "https://tiles.openfreemap.org/natural_earth/**", "https://tiles.openfreemap.org/sprites/**", "https://tiles.openfreemap.org/fonts/**"]) {
    await page.unroute(pattern).catch(() => undefined);
  }
  await page.route("https://tiles.openfreemap.org/planet", (r) =>
    style === "fail" ? r.abort() : style === "error" ? r.fulfill({ status: 500, body: "down" }) : r.fulfill({ json: TILEJSON }),
  );
  // Tiles answer 404, which MapLibre draws as an empty tile without an error; sprites and fonts are not fetched.
  await page.route("https://tiles.openfreemap.org/planet/**", (r) => r.fulfill({ status: 404, body: "" }));
  await page.route("https://tiles.openfreemap.org/natural_earth/**", (r) => r.fulfill({ status: 404, body: "" }));
  await page.route("https://tiles.openfreemap.org/sprites/**", (r) => r.abort());
  await page.route("https://tiles.openfreemap.org/fonts/**", (r) => r.abort());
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
        if (r.width < 47.5 || r.height < 47.5) small.push(`${el.tagName} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 30)}" ${Math.round(r.width)}x${Math.round(r.height)} in .${String(el.parentElement?.className)}`);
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

/** Visible text in main whose computed colour against its (composited) background is under 4.5:1, or 3:1 for large text. */
async function contrast(page: Page) {
  return page.evaluate(() => {
    const parse = (c: string) => {
      const m = c.match(/rgba?\(([^)]+)\)/);
      if (!m) return [0, 0, 0, 0];
      const [r, g, b, a = "1"] = m[1]!.split(/[ ,/]+/).filter(Boolean);
      return [Number(r), Number(g), Number(b), Number(a)];
    };
    const lum = (rgb: number[]) => {
      const [r, g, b] = rgb.map((v) => {
        const s = v! / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const backdrop = (el: Element | null): number[] => {
      const layers: number[][] = [];
      for (let e = el; e; e = e.parentElement) {
        const c = parse(getComputedStyle(e).backgroundColor);
        if (c[3]! > 0) {
          layers.push(c);
          if (c[3] === 1) break;
        }
      }
      let out = [255, 255, 255];
      for (const c of layers.reverse()) out = [0, 1, 2].map((i) => c[i]! * c[3]! + out[i]! * (1 - c[3]!));
      return out;
    };
    const bad: string[] = [];
    const walker = document.createTreeWalker(document.querySelector("main")!, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = (n.textContent ?? "").trim();
      const el = n.parentElement;
      if (!text || !el || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      if (el.closest("option, script, style")) continue;
      const cs = getComputedStyle(el);
      const fg = parse(cs.color);
      const bg = backdrop(el);
      const flat = [0, 1, 2].map((i) => fg[i]! * fg[3]! + bg[i]! * (1 - fg[3]!));
      const [a, b] = [lum(flat), lum(bg)];
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      const px = parseFloat(cs.fontSize);
      const large = px >= 24 || (px >= 18.66 && Number(cs.fontWeight) >= 700);
      if (ratio < (large ? 3 : 4.5)) bad.push(`"${text.slice(0, 40)}" ${ratio.toFixed(2)} (${cs.color} on rgb(${bg.map(Math.round)}), ${px}px)`);
    }
    return bad;
  });
}

/** Tab through the page; every control that lands inside main must show a solid 2 px outline in --focus. */
async function focusRings(page: Page) {
  const seen: string[] = [];
  const bad: string[] = [];
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  for (let i = 0; i < 120; i++) {
    await page.keyboard.press("Tab");
    const r = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || !el.closest("main")) return null;
      const cs = getComputedStyle(el);
      return { name: `${el.tagName} ${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 24)}`, style: cs.outlineStyle, width: cs.outlineWidth, color: cs.outlineColor };
    });
    if (!r) continue;
    seen.push(r.name);
    if (r.style !== "solid" || r.width !== "2px" || r.color !== "rgb(122, 79, 16)") bad.push(`${r.name}: ${r.style} ${r.width} ${r.color}`);
  }
  return { seen, bad };
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: process.env.DESIGN_SHOTS_FULL !== "0" });
}

async function checks(page: Page, label: string, opts: { focus?: boolean } = {}) {
  await page.waitForTimeout(300);
  const m = await layout(page, "main");
  expect(m.scrollWidth, `${label}: sideways scroll ${m.wide.join("; ")}`).toBeLessThanOrEqual(m.clientWidth);
  expect(m.controls, `${label}: controls measured`).toBeGreaterThan(0);
  expect(m.small, `${label}: controls under 48 px`).toEqual([]);
  expect(await contrast(page), `${label}: text contrast`).toEqual([]);
  if (opts.focus !== false) {
    const f = await focusRings(page);
    expect(f.seen.length, `${label}: tabbed controls in main`).toBeGreaterThan(2);
    expect(f.bad, `${label}: focus outline`).toEqual([]);
  }
  const current = page.locator('nav[aria-label="Main"] [aria-current="page"]');
  await expect(current, `${label}: one current nav item`).toHaveCount(1);
  await expect(current).toHaveAttribute("data-nav", "maps");
  const text = await page.locator("main").innerText();
  expect(text, label).not.toMatch(/satellite/i);
  expect(text, label).not.toMatch(/example property/i);
  expect(text, label).not.toMatch(/deyoung/i);
}

const ready = async (page: Page) => {
  await expect(page.locator("#sidebar [data-nav=maps]")).toBeAttached();
  await expect(page.locator(".state-loading")).toHaveCount(0);
};

test("Maps: list, a selected property and the New lead form hold at 1440 and 390", async ({ browser }) => {
  for (const viewport of VIEWPORTS) {
    const { ctx, page } = await signedIn(browser, 3, viewport);
    try {
      const w = viewport.width;
      await page.goto("/map");
      await ready(page);
      const list = page.getByRole("navigation", { name: "Property list" });
      await expect(list.getByRole("button", { name: new RegExp(`^${addressA}`) })).toBeVisible();
      await expect(page.getByText("A map pin is not a verified building match.")).toBeVisible();
      await expect(page.getByRole("heading", { name: "Map and properties", level: 1 })).toBeVisible();
      await expect(page.getByRole("heading", { name: /^Property results \(\d+\)$/ })).toBeVisible();
      await checks(page, `map list ${w}`);
      await shot(page, `2-map-list-${w}`);

      await list.getByRole("button", { name: new RegExp(`^${addressA}`) }).click();
      await expect(page.getByTestId("property-address")).toHaveText(addressA);
      await expect(list.getByRole("button", { name: new RegExp(`^${addressA}`) })).toHaveAttribute("aria-current", "true");
      await expect(page.getByText("Manual pin (entered)")).toBeVisible();
      await checks(page, `map selected ${w}`);
      await shot(page, `2-map-selected-${w}`);

      await page.getByRole("button", { name: "New lead" }).click();
      await expect(page.getByLabel("Address")).toBeVisible();
      await expect(page.getByRole("button", { name: /Place a pin/ })).toBeVisible();
      await checks(page, `map new lead ${w}`, { focus: false });
      await shot(page, `2-map-newlead-${w}`);
      await page.getByRole("button", { name: /Place a pin/ }).click();
      await expect(page.getByLabel("Latitude")).toBeVisible();
      await shot(page, `2-map-newlead-pin-${w}`);
    } finally {
      await ctx.close();
    }
  }
});

test("Maps: the source-down state keeps the list usable, and Retry brings the map back", async ({ browser }) => {
  let n = 10; // one sign-in rate-limit bucket per sign-in: four sign-ins on one address trip the limit (429)
  for (const viewport of VIEWPORTS) {
    for (const style of ["fail", "error"] as const) {
      const { ctx, page } = await signedIn(browser, n++, viewport, style);
      try {
        const w = viewport.width;
        await page.goto("/map");
        await ready(page);
        const down = page.locator(".map-down");
        await expect(down.getByText("Map preview unavailable")).toBeVisible({ timeout: 20000 }); // the panel names the source in its heading and the failure in its message (review F26)
        await expect(down.getByRole("button", { name: "Retry" })).toBeVisible();
        await expect(down.getByRole("button", { name: "Use property list" })).toBeVisible();
        if (style === "fail") {
          await checks(page, `map down ${w}`);
          await shot(page, `2-map-down-${w}`);
        }
        await down.getByRole("button", { name: "Use property list" }).click();
        await expect(page.getByRole("heading", { name: /^Property results/ })).toBeFocused();
        // the list still works while the map is down
        const list = page.getByRole("navigation", { name: "Property list" });
        await list.getByRole("button", { name: new RegExp(`^${addressB}`) }).click();
        await expect(page.getByTestId("property-address")).toHaveText(addressB);
        if (style === "fail") {
          await routeTiles(page, "ok");
          await down.getByRole("button", { name: "Retry" }).click();
          await expect(down).toHaveCount(0);
          await expect(page.getByTestId("map")).toBeVisible();
        }
      } finally {
        await ctx.close();
      }
    }
  }
});

test("Property record: facts, timeline, evidence and projects hold at 1440 and 390", async ({ browser }) => {
  for (const viewport of VIEWPORTS) {
    const { ctx, page } = await signedIn(browser, 5, viewport);
    try {
      const w = viewport.width;
      for (const [id, address, name] of [
        [withHistory, addressA, "history"],
        [bare, addressB, "bare"],
      ] as const) {
        await page.goto(`/properties/${id}`);
        await ready(page);
        await expect(page.getByTestId("property-address")).toHaveText(address);
        const crumbs = page.getByRole("navigation", { name: "Breadcrumb" });
        await expect(crumbs.getByRole("link", { name: "Maps" })).toHaveAttribute("href", `/map?property=${id}`);
        // Roof age is never worked out from entered years: it reads Unknown and says why, with no year in the card.
        const age = page.locator(".stat").first();
        await expect(age).toContainText("Roof age");
        await expect(age.locator(".stat-value")).toHaveText("Unknown");
        await expect(age.locator(".stat-note")).toHaveText(name === "bare" ? "No roof evidence on file" : /contractor-entered and not confirmed/);
        expect(await age.innerText()).not.toMatch(/\b(19|20)\d{2}\b|\byears?\b/i);
        await expect(page.locator(".stat").nth(1)).toContainText("Evidence records");
        await expect(page.locator(".stat").nth(2)).toContainText("Related projects");
        await expect(page.getByText("Weather exposure is not confirmed roof damage")).toBeVisible();
        if (name === "history") {
          await expect(page.locator(".tl-item")).toHaveCount(2);
          await expect(page.getByText("Sources disagree")).toBeVisible();
          await expect(page.getByRole("link", { name: /Open project/ }).first()).toBeVisible();
        } else {
          await expect(page.getByText("No entries yet.")).toBeVisible();
        }
        await checks(page, `property ${name} ${w}`);
        await shot(page, `2-property-${name}-${w}`);
      }
      // Add evidence opens the entry form
      await page.goto(`/properties/${withHistory}`);
      await ready(page);
      await page.getByRole("button", { name: "Add evidence" }).click();
      await expect(page.getByLabel("Year")).toBeVisible();
      await checks(page, `property add entry ${w}`, { focus: false });
      await shot(page, `2-property-addentry-${w}`);
    } finally {
      await ctx.close();
    }
  }
});
