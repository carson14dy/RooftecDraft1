import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";

import { type APIRequestContext, type Browser, expect, request as apiRequest, test } from "@playwright/test";

import { clientFor } from "./addresses";

// A60c: a job in an area whose rules are not set (Missoula, MT: the area's rule_set_key is null) warns on the Agreement tab (the state rules are not set, the federal reminder applies), reads its state window "not set" and offers Prepare
// (legal 1: it warns, it never stops), with an approved quote or without one. The job reads in its area's time zone (America/Denver). Synthetic data only. Needs DATABASE_URL (CI's e2e job starts PostgreSQL with PostGIS).
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ mode: "serial", timeout: 120_000 });
test.use({ actionTimeout: 15_000 });

const client = clientFor("a60c-area-clocks");
const stamp = Date.now();

let baseURL = "";
let owner: { email: string; password: string };
let ownerApi: APIRequestContext;
let bareId = "";
let pricedId = "";

async function call(method: "GET" | "POST" | "PATCH" | "PUT", path: string, data?: unknown) {
  const res = await ownerApi.fetch(path, { method, data });
  return { status: res.status(), body: await res.json() };
}
async function ok(method: "GET" | "POST" | "PATCH" | "PUT", path: string, data?: unknown, expected = 201) {
  const r = await call(method, path, data);
  expect(r.status, `${method} ${path}: ${JSON.stringify(r.body)}`).toBe(expected);
  return r.body;
}

/** A Project at the Missoula point with one synthetic owner contact; priced and approved when asked. */
async function missoulaProject(offset: number, approved: boolean) {
  const n = (stamp % 1000) * 10 + 700 + offset;
  const created = await ok("POST", "/api/projects", {
    idempotencyKey: randomUUID(), workType: "replacement", leadSource: "referral", nextAction: "Agreement", nextActionDue: "2026-12-20",
    contact: { name: "Missoula Example", phone: "406-555-0192", consentText: true, email: `missoula.${n}@example.test`, consentEmail: true },
    property: { addressLine: `${n} Clock Ave`, city: "Missoula", lat: 46.872, lng: -113.994, locationSource: "manual_pin" },
  });
  const id = created.project.id as string;
  if (!approved) return id;
  const m = await ok("GET", `/api/projects/${id}/measurements`, undefined, 200);
  const house = (await ok("POST", `/api/properties/${m.property.id}/structures`, { name: "House", kind: "house" })).id as string;
  const sec = (await ok("POST", `/api/structures/${house}/sections`, { name: "A main", pitch: "6.00", pitchLabel: "measured", pitchSource: "synthetic pitch gauge", stories: 1, layers: 1, system: "asphalt_shingle" })).id as string;
  await ok("POST", `/api/projects/${id}/measurements`, { kind: "roof_area", sectionId: sec, value: "2500", method: "sloped_area_on_roof", source: "synthetic tape" });
  const v = (await ok("POST", `/api/projects/${id}/quote-versions`, { idempotencyKey: randomUUID(), expectedHeadVersionId: null, pricing: { mode: "final-entered", total: "9250.00" } })).version as { id: string };
  const d = await ok("GET", `/api/quote-versions/${v.id}`, undefined, 200);
  await ok("POST", `/api/quote-versions/${v.id}/approve`, { revision: d.version.revision, snapshotSha256: d.hashes.snapshotSha256 }, 200);
  return id;
}

test.beforeAll(async ({ baseURL: base }) => {
  baseURL = base!;
  owner = { email: `a60c-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync(
    "node",
    [
      "server/cli.js", "bootstrap", "--company", "E2E A60c Roofing", "--email", owner.email, "--name", "A60c Owner",
      "--area", "Missoula, MT", "--area-state", "MT", "--area-time-zone", "America/Denver", "--area-centre", "-113.994,46.872", "--area-zoom", "11.5", "--area-box", "-114.75,45.95,-113.65,48.45",
    ],
    { env: { ...process.env, NODE_ENV: "production" }, encoding: "utf8" },
  );
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  await anon.dispose();
  ownerApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(2) } });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  const company = await ok("GET", "/api/company", undefined, 200);
  await ok("PATCH", "/api/company", { name: company.name, revision: company.revision, legalName: "Synthetic Roofing LLC", legalAddress: "200 Example St, Missoula, MT 59801" }, 200);
  await ok("PUT", "/api/company/legal", { companyPhone: "406-555-0100", companyEmail: "office@example.test" }, 201);
  bareId = await missoulaProject(0, false);
  pricedId = await missoulaProject(1, true);
});

test.afterAll(async () => {
  await ownerApi?.dispose();
});

async function signedIn(browser: Browser, who: { email: string; password: string }, n: number) {
  const ctx = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, extraHTTPHeaders: client(n), timezoneId: "America/Denver" });
  const res = await ctx.request.post("/api/auth/sign-in/email", { data: who, headers: { origin: baseURL } });
  expect(res.ok(), `sign-in ${res.status()}`).toBe(true);
  const page = await ctx.newPage();
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  return { ctx, page };
}

test("the Missoula area has no rule set, and its jobs read in Denver time", async () => {
  const areas = await ok("GET", "/api/areas", undefined, 200);
  const list = (Array.isArray(areas) ? areas : areas.areas) as Array<{ name: string; ruleSetKey: string | null; timeZone: string }>;
  expect(list.find((a) => a.name === "Missoula, MT")).toMatchObject({ ruleSetKey: null, timeZone: "America/Denver" });
  for (const id of [bareId, pricedId]) {
    expect((await ok("GET", `/api/projects/${id}`, undefined, 200)).time_zone).toBe("America/Denver");
    expect((await ok("GET", `/api/projects/${id}/agreement`, undefined, 200)).ruleSet).toMatchObject({ known: false, reason: "Montana rules not set yet" });
  }
});

for (const [label, pick] of [["no approved quote", () => bareId], ["an approved quote", () => pricedId]] as const) {
  test(`the Owner reads the Montana warning and the federal reminder on a Missoula job with ${label}, and Prepare is offered`, async ({ browser }) => {
    const { ctx, page } = await signedIn(browser, owner, 3);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    try {
      await page.goto(`/projects/${pick()}/agreement`);
      await expect(page.getByRole("heading", { level: 1 })).toContainText("Clock Ave");
      await expect(page.getByText("Montana rules not set: cancellation dates aren't tracked for this job.")).toBeVisible();
      await expect(page.getByText(/stays held/)).toHaveCount(0);
      await expect(page.getByText("Federal rule (FTC Cooling-Off Rule, 16 CFR 429): the customer may cancel until midnight of the third business day after signing.")).toBeVisible();
      await expect(page.getByText("State right to cancel", { exact: true })).toBeVisible();
      await expect(page.getByText("not set", { exact: true }).first()).toBeVisible();
      await expect(page.getByRole("button", { name: "Prepare the agreement…" })).toHaveCount(1);
      expect(errors).toEqual([]);
    } finally {
      await ctx.close();
    }
  });
}
