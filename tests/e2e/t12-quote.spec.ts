import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { type APIRequestContext, type Browser, expect, type Page, request as apiRequest, test } from "@playwright/test";

// T12 on screen (P04; FX06, FX07, FX02), with the real constants (0.5): the Owner prepares a direct-rate version of
// the FX06 roof, whose total reads "unknown" with its reason and never $0.00, and whose Approve button is
// disabled with that reason; a typed final price is approved with no acknowledgment control, its warnings stay
// frozen with it, its PDF opens as application/pdf with the hash the screen shows, and acceptance is held, with
// the reason on screen, while price-hold days (CLK-10) are unset. FX07: an approved version keeps $9,250.00 after
// the live inputs move to $9,620.00. The Estimator prepares but sees no Approve, Accept, typed price or internal
// figures. At 1440 and 390 px nothing scrolls sideways and every control is 48 x 48 or larger. Crew is sent to
// the crew page. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ mode: "serial", timeout: 120_000 });

// Each signed-in browser gets its own client address, as behind the production proxy, so sign-in rate limits
// never couple these tests to each other, to other files or to a re-run against the same server.
const RUN = 1 + Math.floor(Math.random() * 250);
const client = (n: number) => ({ "x-forwarded-for": `10.93.${n}.${RUN}` });

interface Login {
  email: string;
  password: string;
}

let baseURL = "";
let owner: Login;
let estimatorUserId = "";
let estimator: Login;
let crew: Login;
let ownerApi: APIRequestContext;
let stamp = 0;
let fx06 = "";
let fx07 = "";
let fx07SectionA = "";
let fx07AreaA = "";

async function call(method: "GET" | "POST" | "PATCH", path: string, data?: unknown) {
  const res = await ownerApi.fetch(path, { method, data });
  return { status: res.status(), body: await res.json() };
}

async function ok(method: "GET" | "POST" | "PATCH", path: string, data?: unknown, expected = 201) {
  const r = await call(method, path, data);
  expect(r.status, `${method} ${path}: ${JSON.stringify(r.body)}`).toBe(expected);
  return r.body;
}

let projects = 0;
/** A Project on its own synthetic address; returns the project and property ids. */
async function project() {
  projects += 1;
  const created = await ok("POST", "/api/projects", {
    idempotencyKey: randomUUID(),
    workType: "replacement",
    leadSource: "referral",
    nextAction: "Quote",
    nextActionDue: "2026-11-20",
    property: { addressLine: `${(stamp % 1000) * 10 + projects} Quote Ave`, city: "Sioux Falls", lat: 43.52 + projects / 1000, lng: -96.73, locationSource: "manual_pin" },
  });
  const projectId = created.project.id as string;
  const m = await ok("GET", `/api/projects/${projectId}/measurements`, undefined, 200);
  return { projectId, propertyId: m.property.id as string };
}

const structure = async (propertyId: string, name: string, kind: "house" | "detached_garage") => (await ok("POST", `/api/properties/${propertyId}/structures`, { name, kind })).id as string;

async function section(structureId: string, name: string, pitch: string | { low: string; high: string }) {
  const p = typeof pitch === "string" ? { pitch } : { pitchLow: pitch.low, pitchHigh: pitch.high, pitchHighInclusive: true };
  return (await ok("POST", `/api/structures/${structureId}/sections`, { name, ...p, pitchLabel: "measured", pitchSource: "synthetic pitch gauge", stories: 1, layers: 1, system: "asphalt_shingle" })).id as string;
}

async function area(projectId: string, sectionId: string, sqFt: string, correcting?: string) {
  const body = { kind: "roof_area", sectionId, value: sqFt, method: "sloped_area_on_roof", source: "synthetic tape", ...(correcting ? { supersedes: correcting, reason: "synthetic re-measure" } : {}) };
  return (await ok("POST", `/api/projects/${projectId}/measurements`, body)).measurement.id as string;
}

async function edges(projectId: string, structureId: string) {
  for (const [kind, inches] of Object.entries({ eave: 1200, rake: 960, hip: 0, ridge: 480, valley: 0 })) {
    await ok("POST", `/api/projects/${projectId}/measurements`, { structureId, kind, edge: { feet: String(Math.floor(inches / 12)), inches: String(inches % 12) }, method: "tape", source: "synthetic tape" });
  }
  for (const [kind, count] of Object.entries({ roof_vent: "4", pipe_boot: "2" })) {
    await ok("POST", `/api/projects/${projectId}/measurements`, { structureId, kind, count, method: "count", source: "synthetic count" });
  }
}

test.beforeAll(async ({ baseURL: base }) => {
  baseURL = base!;
  stamp = Date.now();
  owner = { email: `quote-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E Quote Roofing", "--email", owner.email, "--name", "Quote Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  ownerApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(2) } });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  const invite = async (role: "estimator" | "crew"): Promise<Login> => {
    const login = { email: `quote-${role}-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-${role}` };
    const res = await ownerApi.post("/api/members", { data: { email: login.email, name: `Quote ${role}`, role } });
    expect(res.status()).toBe(201);
    const invited = await res.json();
    if (role === "estimator") estimatorUserId = invited.member.user_id as string;
    expect((await anon.post("/api/auth/reset-password", { data: { token: invited.setPasswordToken, newPassword: login.password } })).ok()).toBe(true);
    return login;
  };
  estimator = await invite("estimator");
  crew = await invite("crew");
  await anon.dispose();

  // FX06's roof: A 1500 sq ft at 6/12, B 1000 sq ft at 6.50-7.50/12, the garage's G unmeasured.
  const a = await project();
  fx06 = a.projectId;
  const house = await structure(a.propertyId, "House", "house");
  const garage = await structure(a.propertyId, "Detached garage", "detached_garage");
  await area(fx06, await section(house, "A main", "6.00"), "1500");
  await area(fx06, await section(house, "B rear", { low: "6.50", high: "7.50" }), "1000");
  await section(garage, "G garage", "4.00");
  await edges(fx06, house);

  // FX07's roof: A 1500 sq ft at 6/12 and B 1000 sq ft at 5/12, 25.00 squares.
  const b = await project();
  fx07 = b.projectId;
  const house7 = await structure(b.propertyId, "House", "house");
  fx07SectionA = await section(house7, "A main", "6.00");
  fx07AreaA = await area(fx07, fx07SectionA, "1500");
  await area(fx07, await section(house7, "B front", "5.00"), "1000");
});

test.afterAll(async () => ownerApi?.dispose());

async function signedIn(browser: Browser, who: Login, n: number, viewport = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ baseURL, viewport, deviceScaleFactor: 1, extraHTTPHeaders: client(n) });
  const res = await ctx.request.post("/api/auth/sign-in/email", { data: who, headers: { origin: baseURL } });
  expect(res.ok(), `sign-in ${res.status()}`).toBe(true);
  const page = await ctx.newPage();
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  return { ctx, page };
}

const quotePath = (projectId: string) => `/projects/${projectId}/quote`;

/** Page-level horizontal scroll and every visible control's box; a radio or checkbox counts by its label. */
async function layout(page: Page) {
  return page.evaluate(() => {
    const small: string[] = [];
    let controls = 0;
    for (const el of document.querySelectorAll("a[href], button, input:not([type=hidden]), select, textarea, summary")) {
      if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      const target = el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio") ? (el.closest("label") ?? el) : el;
      const r = target.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      controls += 1;
      if (r.width < 47.5 || r.height < 47.5) small.push(`${el.tagName} "${(el.textContent ?? "").trim().slice(0, 30)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return { scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth, controls, small };
  });
}

test("FX06: an unknown total reads unknown and cannot be approved; a typed price is approved with no acknowledgment, keeps its warnings, and its PDF opens", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 3);
  try {
    await page.goto(quotePath(fx06));
    await expect(page.getByTestId("finding")).toContainText("No version yet");
    const form = page.getByRole("form", { name: "Prepare a version" });
    // The live draft's direct-rate total is unknown (the garage is not measured); it never reads $0.00.
    await expect(form.locator('[data-mode="cash"]')).toContainText("unknown");
    await expect(form.locator('[data-mode="final-entered"]')).toBeVisible();
    await expect(page.getByTestId("overhead-refused")).toHaveText("Company maximum unset (PRC-8): overrides are refused");
    await expect(page.locator("main")).not.toContainText("$0.00");

    await form.getByRole("button", { name: "Prepare version 1" }).click();
    const detail = page.getByTestId("version-detail");
    await expect(detail).toHaveAttribute("data-version", "1");
    await expect(detail.getByTestId("detail-total")).toContainText("unknown");
    await expect(detail.locator('.state-pill[data-state="draft"]')).toHaveText("Awaiting approval");
    const approve = page.getByRole("button", { name: "Approve version 1" });
    await expect(approve).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByTestId("approve-blocked")).toContainText("Cannot approve");
    // aria-disabled keeps the button focusable with its reason; a forced click still does nothing: the screen sends
    // no approval at all, so the server's own refusal is never what holds it (review F40).
    const approvals: string[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST" && r.url().endsWith("/approve")) approvals.push(r.url());
    });
    await approve.click({ force: true });
    await page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/approve"), { timeout: 1500 }).catch(() => null);
    expect(approvals).toEqual([]);
    await expect(detail.locator('.state-pill[data-state="draft"]')).toBeVisible();
    await expect(page.getByTestId("approved-note")).toHaveCount(0);
    // The customer preview prints "not set" for the unknown total, never 0.00, and no warning text.
    const preview = page.getByTestId("doc-preview");
    await expect(preview).toContainText("Total: not set");
    await expect(preview).toContainText("G garage: asphalt shingles, area not measured, pitch 4.00/12");
    await expect(preview).not.toContainText(/(?<![\d.,])0\.00(?!\d)/);
    const warnings = page.getByTestId("version-warnings");
    await expect(warnings).toContainText("Area not measured");
    await expect(warnings).toContainText("Price-hold days unset");
    await expect(warnings).toContainText("they never block finalizing (FX06)");
    await expect(page.getByRole("button", { name: /dismiss|acknowledge/i })).toHaveCount(0);
    await expect(page.locator("main")).not.toContainText("$0.00");

    // A draft head carries no supersede warning (review F8).
    await expect(form.getByTestId("supersede-warning")).toHaveCount(0);

    // A typed final price (PRC-11) can be approved, with no acknowledgment control anywhere.
    await form.locator('[data-mode="final-entered"]').click();
    await form.getByLabel("Typed final price, dollars").fill("12500.00");
    await form.getByRole("button", { name: "Prepare version 2" }).click();
    await expect(detail).toHaveAttribute("data-version", "2");
    await expect(detail.getByTestId("detail-total")).toHaveText("$12,500.00");
    const actions = page.getByTestId("version-actions");
    await expect(actions.getByRole("checkbox")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Approve version 2" })).not.toHaveAttribute("aria-disabled", "true");
    await page.getByRole("button", { name: "Approve version 2" }).click();
    await expect(page.getByTestId("approved-note")).toContainText("Version 2 approved");
    // The nonblocking floor note (A5), each figure named by its own test; the floor is not checked while PRC-7 is unset.
    await expect(page.getByTestId("approved-note")).toContainText("Margin floor, on gross margin, (S - D) / S, before overhead: ");
    await expect(page.getByTestId("approved-note")).toContainText("Back-solved margin, (S - D(1 + h)) / S: ");
    await expect(page.getByTestId("approved-note")).toContainText("A note, never a block.");
    await expect(detail.locator('.state-pill[data-state="approved"]')).toHaveText("Approved");
    // Preparing on top of an approved version warns that it can then no longer be accepted (review F8).
    await expect(form.getByTestId("supersede-warning")).toContainText("Version 2 is approved");
    await expect(form.getByTestId("supersede-warning")).toContainText("version 2 can no longer be accepted, even if version 3 is later returned or voided");
    await expect(warnings).toContainText("Typed final price");
    await expect(warnings).toContainText("Area not measured");
    await expect(preview).toContainText("Total: $12,500.00");
    await expect(preview).toContainText(/Dated: [A-Z][a-z]+ \d{1,2}, \d{4}/);
    await expect(preview).toContainText("Price valid until: not yet set (price-hold days pending)");
    // Version 1 is superseded; the list says so.
    await expect(page.getByTestId("versions-table").locator('tr[data-version="1"]')).toContainText("Superseded");

    // The PDF opens as application/pdf, with the hash the record shows.
    const shown = (await page.getByTestId("document-hash").locator(".hash").textContent())!.trim();
    expect(shown).toMatch(/^[0-9a-f]{12}$/);
    const href = await page.getByTestId("open-pdf").getAttribute("href");
    const pdf = await page.request.get(href!);
    expect(pdf.status()).toBe(200);
    expect(pdf.headers()["content-type"]).toBe("application/pdf");
    expect(pdf.headers()["x-rooftec-document-sha256"]!.startsWith(shown)).toBe(true);
    expect((await pdf.body()).subarray(0, 5).toString("latin1")).toBe("%PDF-");

    // Acceptance is bound to that hash, and held while price-hold days (CLK-10) are unset, as the API holds it.
    const accept = page.getByTestId("accept-form");
    await expect(accept).toContainText("Sending is never acceptance");
    await expect(accept.getByTestId("bound-hash")).toContainText(pdf.headers()["x-rooftec-document-sha256"]!);
    await expect(page.getByTestId("accept-blocked")).toContainText("CLK-10");
    await expect(accept.getByRole("button", { name: "Record acceptance" })).toHaveAttribute("aria-disabled", "true");
    const v2 = (await call("GET", `/api/projects/${fx06}/quote`)).body.versions.at(-1);
    expect(v2).toMatchObject({ number: 2, state: "approved", validUntil: { known: false, reason: "unset (CLK-10)" } });
    const refused = await call("POST", `/api/quote-versions/${v2.id}/accept`, {
      revision: v2.revision,
      documentSha256: v2.documentSha256,
      idempotencyKey: randomUUID(),
      method: "signed_paper",
      note: "Synthetic: the screen holds this; the API must too.",
    });
    expect(refused.status).toBe(409);
    expect(refused.body.error).toBe("validity_unknown");

    // Warnings are frozen with the version: a reload shows the same ones.
    await page.reload();
    await expect(page.getByTestId("version-warnings")).toContainText("Typed final price");
    await expect(page.locator("main")).not.toContainText("$0.00");
  } finally {
    await ctx.close();
  }
});

test("FX07: an approved version keeps $9,250.00 after the live inputs move to $9,620.00", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 4);
  try {
    await page.goto(quotePath(fx07));
    const form = page.getByRole("form", { name: "Prepare a version" });
    await expect(form.locator('[data-mode="cash"]')).toContainText("$9,250.00");
    await form.getByRole("button", { name: "Prepare version 1" }).click();
    const detail = page.getByTestId("version-detail");
    await expect(detail.getByTestId("detail-total")).toHaveText("$9,250.00");
    await page.getByRole("button", { name: "Approve version 1" }).click();
    await expect(detail.locator('.state-pill[data-state="approved"]')).toBeVisible();
    const hash = (await page.getByTestId("document-hash").locator(".hash").textContent())!.trim();
    await expect(page.getByTestId("doc-preview")).toContainText("House, A main: asphalt shingles, 15.00 squares, pitch 6.00/12");

    // The live roof moves: A is re-measured at 1600 sq ft.
    await area(fx07, fx07SectionA, "1600", fx07AreaA);
    await page.reload();
    await expect(form.locator('[data-mode="cash"]')).toContainText("$9,620.00");
    await expect(detail.getByTestId("detail-total")).toHaveText("$9,250.00");
    await expect(page.getByTestId("versions-table").locator('tr[data-version="1"]')).toContainText("$9,250.00");
    await expect(page.getByTestId("document-hash").locator(".hash")).toHaveText(hash);
    await expect(page.getByTestId("document-hash")).toContainText("verified");
    await expect(page.getByTestId("doc-preview")).toContainText("15.00 squares");
    await expect(page.getByTestId("doc-preview")).not.toContainText("16.00 squares");
  } finally {
    await ctx.close();
  }
});

test("a phone's apostrophe prints; text the PDF cannot print is named, with where to correct it, before approval (W3)", async ({ browser }) => {
  // A section named with an arrow the PDF cannot print, and one with a phone's curly apostrophe, which prints.
  const p = await project();
  const house = await structure(p.propertyId, "House", "house");
  await area(p.projectId, await section(house, "A \u2192 main", "6.00"), "1500");
  await area(p.projectId, await section(house, "B\u2019s rear", "5.00"), "1000");
  await edges(p.projectId, house);
  const { ctx, page } = await signedIn(browser, owner, 9);
  try {
    await page.goto(quotePath(p.projectId));
    const form = page.getByRole("form", { name: "Prepare a version" });
    await form.getByLabel("Work not included").fill("Owner\u2019s gutters \u2013 front");
    await form.getByRole("button", { name: "Prepare version 1" }).click();
    const detail = page.getByTestId("version-detail");
    await expect(detail).toHaveAttribute("data-version", "1");
    const advice = 'Roof section 1 ("House, A ? main") holds "\u2192" (U+2192): correct the structure or section name on Measurements, then prepare a new version.';
    await expect(page.getByTestId("finding")).toHaveText(`Version 1 cannot be approved yet. ${advice}`);
    await expect(page.getByTestId("unprintable")).toContainText(advice);
    await expect(page.getByTestId("approve-blocked")).toContainText(advice);
    await expect(page.getByRole("button", { name: "Approve version 1" })).toHaveAttribute("aria-disabled", "true");
    const preview = page.getByTestId("doc-preview");
    await expect(preview).toContainText("House, B\u2019s rear: asphalt shingles, 10.00 squares, pitch 5.00/12");
    await expect(preview).toContainText("Owner\u2019s gutters \u2013 front");
    // The floor is named by its own test beside the back-solved margin (open item 10).
    await expect(page.getByTestId("version-internal")).toContainText("on gross margin, (S - D) / S, before overhead");
    await expect(page.getByTestId("version-internal")).toContainText("(S - D(1 + h)) / S");
  } finally {
    await ctx.close();
  }
});

test("the Estimator prepares a version but sees no Approve, Accept, typed price or internal figures", async ({ browser }) => {
  // A15: the Estimator prepares and reads quotes on a job they sold.
  expect((await ownerApi.post(`/api/projects/${fx07}/sold-by`, { data: { userId: estimatorUserId } })).ok()).toBe(true);
  const { ctx, page } = await signedIn(browser, estimator, 5);
  try {
    await page.goto(quotePath(fx07));
    const form = page.getByRole("form", { name: "Prepare a version" });
    await expect(form.locator('[data-mode="cash"]')).toBeVisible();
    await expect(form.locator('[data-mode="final-entered"]')).toHaveCount(0);
    await expect(page.getByTestId("prepare-internal")).toHaveCount(0);
    await expect(page.getByTestId("version-actions")).toHaveCount(0);
    await expect(page.getByTestId("version-internal")).toHaveCount(0);
    await expect(page.getByTestId("estimator-note")).toBeVisible();
    await expect(page.getByRole("button", { name: /^Approve/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Record acceptance" })).toHaveCount(0);

    await form.locator('[data-mode="insurance"]').click();
    await expect(form.locator('[data-mode="insurance"]')).toContainText("$10,920.00");
    await form.getByRole("button", { name: "Prepare version 2" }).click();
    const detail = page.getByTestId("version-detail");
    await expect(detail).toHaveAttribute("data-version", "2");
    await expect(detail.getByTestId("detail-total")).toHaveText("$10,920.00");
    await expect(detail.locator('.state-pill[data-state="draft"]')).toHaveText("Awaiting approval");
    await expect(page.getByRole("button", { name: /^Approve/ })).toHaveCount(0);
    await expect(page.getByTestId("version-internal")).toHaveCount(0);
    await expect(page.locator("main")).not.toContainText("$0.00");
  } finally {
    await ctx.close();
  }
});

test("at 1440 and 390 px the Quote screen does not scroll sideways, and every control is 48 x 48 or larger", async ({ browser }) => {
  // Its own versions, so it runs alone (review F41): v1 returned, v2 a typed $12,500.00 approved and then
  // superseded, v3 a current draft.
  const p = await project();
  const house = await structure(p.propertyId, "House", "house");
  await area(p.projectId, await section(house, "A main", "6.00"), "1500");
  await area(p.projectId, await section(house, "B front", "5.00"), "1000");
  const prep = async (pricing: unknown, head: string | null) =>
    (await ok("POST", `/api/projects/${p.projectId}/quote-versions`, { idempotencyKey: randomUUID(), expectedHeadVersionId: head, pricing })).version as { id: string; revision: number };
  const v1 = await prep({ mode: "direct-rate", basis: "cash" }, null);
  await ok("POST", `/api/quote-versions/${v1.id}/return`, { revision: v1.revision, reason: "Synthetic: re-measure the rear slope" }, 200);
  const v2 = await prep({ mode: "final-entered", total: "12500.00" }, v1.id);
  const v2detail = await ok("GET", `/api/quote-versions/${v2.id}`, undefined, 200);
  await ok("POST", `/api/quote-versions/${v2.id}/approve`, { revision: v2detail.version.revision, snapshotSha256: v2detail.hashes.snapshotSha256 }, 200);
  await prep({ mode: "direct-rate", basis: "cash" }, v2.id);
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    const { ctx, page } = await signedIn(browser, owner, viewport.width === 390 ? 6 : 7, viewport);
    try {
      const quote = await call("GET", `/api/projects/${p.projectId}/quote`);
      expect((quote.body.versions as { state: string; superseded: boolean }[]).map((v) => `${v.state}${v.superseded ? ", superseded" : ""}`)).toEqual([
        "returned, superseded",
        "approved, superseded",
        "draft",
      ]);
      for (const v of quote.body.versions as { id: string; number: number }[]) {
        await page.goto(`${quotePath(p.projectId)}?version=${v.id}`);
        await expect(page.getByTestId("version-detail")).toHaveAttribute("data-version", String(v.number));
        await page.locator("details").evaluateAll((all) => all.forEach((d) => ((d as HTMLDetailsElement).open = true)));
        await page.locator('[data-mode="final-entered"]').click();
        const m = await layout(page);
        expect(m.scrollWidth, `version ${v.number} at ${viewport.width} px scrolls sideways`).toBeLessThanOrEqual(m.clientWidth);
        expect(m.controls).toBeGreaterThan(10);
        expect(m.small, `version ${v.number} at ${viewport.width} px: controls under 48 px`).toEqual([]);
      }
      if (viewport.width === 390) {
        await expect(page.getByTestId("versions-phone")).toBeVisible();
        await expect(page.getByTestId("versions-table")).toBeHidden();
        await expect(page.getByTestId("versions-phone")).toContainText("$12,500.00");
      } else {
        await expect(page.getByTestId("versions-table")).toBeVisible();
      }
    } finally {
      await ctx.close();
    }
  }
});

test("Crew is sent to the crew page", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, crew, 8);
  try {
    await page.goto(quotePath(fx06));
    await expect(page).toHaveURL(/\/crew$/);
  } finally {
    await ctx.close();
  }
});
