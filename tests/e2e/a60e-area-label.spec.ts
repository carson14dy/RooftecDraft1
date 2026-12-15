import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { expect, request as apiRequest, test } from "@playwright/test";

import { clientFor } from "./addresses";

// A60e: the map's area switcher is named "Map area" in English and "Área del mapa" in Español, on the real /maps screen (the unit test reads
// only translate()). The company has two areas so the switcher shows; the person's language goes through /api/me/language. Tiles are blocked
// as in a60b-area.spec.ts. Synthetic data only. Needs DATABASE_URL. The sign-in carries this spec's own client address (tests/e2e/addresses.ts).
const client = clientFor("a60e-area-label");
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.setTimeout(120_000);

const TILEJSON = { tilejson: "2.2.0", tiles: ["https://tiles.openfreemap.org/planet/{z}/{x}/{y}.pbf"], minzoom: 0, maxzoom: 14 };
const SIOUX_FALLS = { name: "Sioux Falls, SD", state: "SD", timeZone: "America/Chicago", centre: { lon: -96.73, lat: 43.545 }, zoom: 11, bbox: [-97.0, 43.3, -96.4, 43.8] };

test("the map's area switcher is named in English, then in Español, on the real screen", async ({ playwright, baseURL }) => {
  const base = baseURL!;
  const login = { email: `a60e-label-${Date.now()}` + "@" + "rooftec.test", password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", `E2E A60e Label ${Date.now()}`, "--email", login.email, "--name", "A60e Label Owner",
    "--area", "Missoula, MT", "--area-state", "MT", "--area-time-zone", "America/Denver", "--area-centre", "-113.994,46.872", "--area-zoom", "11.5", "--area-box", "-114.75,45.95,-113.65,48.45"], { env: { ...process.env, NODE_ENV: "production" }, encoding: "utf8" });
  const anon = await apiRequest.newContext({ baseURL: base, extraHTTPHeaders: { origin: base, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: login.password } })).ok()).toBe(true);
  await anon.dispose();
  const browser = await playwright.chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const context = await browser.newContext({ baseURL: base, viewport: { width: 1440, height: 900 } });
  try {
    expect((await context.request.post("/api/auth/sign-in/email", { data: login, headers: { origin: base, ...client(1) } })).ok()).toBe(true);
    const sf = await context.request.post("/api/areas", { data: SIOUX_FALLS });
    expect(sf.status(), await sf.text()).toBe(201);

    const page = await context.newPage();
    await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
    await page.route("https://tiles.openfreemap.org/planet", (r) => r.fulfill({ json: TILEJSON }));
    await page.route("https://tiles.openfreemap.org/planet/**", (r) => r.fulfill({ status: 404, body: "" }));
    await page.route("https://tiles.openfreemap.org/natural_earth/**", (r) => r.fulfill({ status: 404, body: "" }));

    await page.goto("/maps");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("combobox", { name: "Map area" })).toBeVisible();
    await expect(page.getByTestId("map-area")).toHaveAttribute("aria-label", "Map area");

    expect((await context.request.put("/api/me/language", { data: { language: "es" }, headers: { origin: base } })).ok()).toBe(true);
    await page.goto("/maps");
    await expect(page.locator("html")).toHaveAttribute("lang", "es");
    await expect(page.getByRole("combobox", { name: "Área del mapa" })).toBeVisible();
    await expect(page.getByTestId("map-area")).toHaveAttribute("aria-label", "Área del mapa");
    // The area names themselves are names and stay as they are.
    await expect(page.getByTestId("map-area").locator("option")).toHaveText(["Missoula, MT", "Sioux Falls, SD"]);

    expect((await context.request.put("/api/me/language", { data: { language: "en" }, headers: { origin: base } })).ok()).toBe(true);
  } finally {
    await browser.close();
  }
});
