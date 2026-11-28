import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { expect, request as apiRequest, test } from "@playwright/test";

import { NAV, shellHref } from "../../app/shell/links";

// A4 (plan 4.1, "Links during the build"): every link of the office frame reaches a page in the production build.
// No page is replaced yet, so each leads to the old screen that does that job today (app/shell/links.ts); the test
// opens each as the Owner/Admin and requires a page that is not the 404 page, with no page error. Synthetic data only.
// Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

const RUN = randomBytes(1)[0]! % 200;
const client = (n: number) => ({ "x-forwarded-for": `10.94.${n}.${RUN}` });

/** The design links the office frame's blocks carry, as [file, fragment] (the eight tabs, the logo, Settings and the rest). */
function frameLinks(): [string, string][] {
  const out = new Map<string, [string, string]>([
    ["Artboard-brj7", ["Artboard-brj7", ""]],
    ["Survey2-Crew", ["Survey2-Crew", ""]],
  ]);
  for (const f of ["Header", "Nav", "Foot", "Rail"]) {
    const text = readFileSync(new URL(`../../app/ui/generated/_shell/${f}.tsx`, import.meta.url), "utf8");
    for (const m of text.matchAll(/hr\(v, "([^"]+)"(?:, "([^"]*)")?\)/g)) out.set(m[1]! + (m[2] ?? ""), [m[1]!, m[2] ?? ""]);
  }
  return [...out.values()];
}

let owner = { email: "", password: "" };

test.beforeAll(async ({ baseURL }) => {
  owner = { email: `a4-owner-${Date.now()}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E A4 Roofing", "--email", owner.email, "--name", "A4 Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  await anon.dispose();
});

test("every nav link of the office frame reaches a page in the production build", async ({ browser, baseURL }) => {
  const links = frameLinks();
  for (const t of NAV) expect(links.map(([f]) => f), t.label).toContain(t.file);
  const ctx = await browser.newContext({ baseURL, extraHTTPHeaders: client(2) });
  expect((await ctx.request.post("/api/auth/sign-in/email", { data: owner, headers: { origin: baseURL! } })).ok()).toBe(true);
  const page = await ctx.newPage();
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const seen = new Map<string, string>();
  for (const [file, hash] of links) {
    const href = file + hash;
    const to = shellHref(file, hash);
    if (seen.has(to)) continue;
    const res = await page.goto(to);
    expect(res?.status(), `${href} -> ${to}`).toBe(200);
    // An old screen draws its heading once it has loaded; the 404 page says so in its heading.
    const h1 = page.locator("h1").first();
    await expect(h1, `${href} -> ${to}`).toBeVisible({ timeout: 15_000 });
    const text = (await h1.textContent()) ?? "";
    expect(text, `${href} -> ${to}`).not.toMatch(/^\s*404\b|Not Found/i);
    seen.set(to, text.trim());
  }
  console.log(`a4 office links: ${links.length} design links, ${seen.size} addresses: ${[...seen].map(([a, h]) => `${a} (${h})`).join("; ")}`);
  expect(errors).toEqual([]);
  await ctx.close();
});
