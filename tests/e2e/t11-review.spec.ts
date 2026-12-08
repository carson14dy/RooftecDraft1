import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { type APIRequestContext, type Browser, expect, type Page, request as apiRequest, test } from "@playwright/test";

// T11 review regressions on the Measurements screen: a correction keeps "includes waste" (F2); a section edit that
// leaves the pitch alone keeps its source and time (F6); edges and counts recover after a partial failure (F8); a
// 409 reloads so the next try uses the current revision or head (F9); the header names a cause that leaves a
// total unknown (F11); the totals say what they sum (F21); a typed report total does not default to "Measured on
// the roof" (F22); buttons name their section and focus follows the inline forms (F28); a long warnings list does
// not leave an empty column (F29); a known takeoff line shows its order units and, to the Owner only, its unit
// price (F32). Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ mode: "serial" });

// Each browser gets its own client address, as behind the production proxy, so sign-in rate limits never couple
// these tests to each other, to other files or to a re-run against the same server (see t8-photos.spec.ts).
const RUN = 1 + Math.floor(Math.random() * 250);
const client = (n: number) => ({ "x-forwarded-for": `10.92.${n}.${RUN}` });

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

test.beforeAll(async ({ baseURL: base }) => {
  baseURL = base!;
  stamp = Date.now();
  owner = { email: `review-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E Review Roofing", "--email", owner.email, "--name", "Review Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  ownerApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(2) } });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  estimator = { email: `review-estimator-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-est` };
  const res = await ownerApi.post("/api/members", { data: { email: estimator.email, name: "Review estimator", role: "estimator" } });
  expect(res.status()).toBe(201);
  const invited = await res.json();
  estimatorUserId = invited.member.user_id as string;
  expect((await anon.post("/api/auth/reset-password", { data: { token: invited.setPasswordToken, newPassword: estimator.password } })).ok()).toBe(true);
  await anon.dispose();
});

test.afterAll(async () => ownerApi?.dispose());

async function signedIn(browser: Browser, who: Login, n: number, viewport = { width: 1280, height: 800 }) {
  const ctx = await browser.newContext({ baseURL, viewport, deviceScaleFactor: 1, extraHTTPHeaders: client(n) });
  const res = await ctx.request.post("/api/auth/sign-in/email", { data: who, headers: { origin: baseURL } });
  expect(res.ok(), `sign-in ${res.status()}`).toBe(true);
  const page = await ctx.newPage();
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  return { ctx, page };
}

async function call(method: "GET" | "POST" | "PATCH", path: string, data?: unknown) {
  const res = await ownerApi.fetch(path, { method, data });
  return { status: res.status(), body: await res.json() };
}

let projects = 0;
/** A Project with one structure; returns its ids. */
async function project(structure = "House") {
  projects += 1;
  const created = await call("POST", "/api/projects", {
    idempotencyKey: randomUUID(),
    workType: "replacement",
    leadSource: "referral",
    nextAction: "Measure",
    nextActionDue: "2026-11-20",
    property: { addressLine: `${(stamp % 1000) * 10 + projects} Review Ave`, city: "Sioux Falls", lat: 43.5 + projects / 1000, lng: -96.7, locationSource: "manual_pin" },
  });
  expect(created.status).toBe(201);
  const projectId = created.body.project.id as string;
  const m = await call("GET", `/api/projects/${projectId}/measurements`);
  const s = await call("POST", `/api/properties/${m.body.property.id}/structures`, { name: structure, kind: "house" });
  expect(s.status).toBe(201);
  return { projectId, structureId: s.body.id as string };
}

async function section(structureId: string, body: Record<string, unknown>) {
  const r = await call("POST", `/api/structures/${structureId}/sections`, { pitchLabel: "measured", pitchSource: "synthetic pitch gauge", stories: 1, layers: 1, system: "asphalt_shingle", ...body });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body as { id: string; revision: number; pitchSource: string; pitchAt: string };
}

async function measure(projectId: string, body: Record<string, unknown>) {
  const r = await call("POST", `/api/projects/${projectId}/measurements`, { source: "synthetic tape", ...body });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.measurement as { id: string };
}

async function sectionView(projectId: string, sectionId: string) {
  const v = await call("GET", `/api/projects/${projectId}/measurements`);
  for (const st of v.body.structures) for (const s of st.sections) if (s.id === sectionId) return s;
  throw new Error("section not found");
}

const slot = (page: Page, sectionName: string, kind: string) => page.locator(`article[data-section="${sectionName}"] [data-slot="${kind}"]`);

test("F22: a typed report total does not default its source to 'Measured on the roof'", async ({ browser }) => {
  const { projectId, structureId } = await project();
  await section(structureId, { name: "G", pitch: "5.00" });
  const { ctx, page } = await signedIn(browser, owner, 14);
  try {
    await page.goto(`/projects/${projectId}/measurements`);
    const area = slot(page, "G", "roof_area");
    await area.getByRole("button", { name: /^Enter/ }).click();
    await expect(area.getByLabel("Source")).toHaveValue("Measured on the roof");
    await area.getByLabel("How").selectOption("typed_report_total");
    // The source of an entered report total is the report, typed by the user, not the roof.
    await expect(area.getByLabel("Source")).toHaveValue("");
    await area.getByLabel("Roof area, sq ft").fill("2300");
    await area.getByRole("button", { name: "Save" }).click();
    expect(await area.getByLabel("Source").evaluate((el) => (el as HTMLInputElement).validity.valueMissing)).toBe(true);
    await area.getByLabel("Source").fill("Synthetic report p.2");
    await area.getByRole("button", { name: "Save" }).click();
    await expect(area).toContainText("typed report total (entered) · Synthetic report p.2");
  } finally {
    await ctx.close();
  }
});

test("F2: correcting a typed report total that includes waste keeps 'includes waste'", async ({ browser }) => {
  const { projectId, structureId } = await project();
  const w = await section(structureId, { name: "W", pitch: "5.00" });
  await measure(projectId, { kind: "roof_area", sectionId: w.id, value: "2300", method: "typed_report_total", includesWaste: true, source: "Synthetic report p.2" });
  const { ctx, page } = await signedIn(browser, owner, 3);
  try {
    await page.goto(`/projects/${projectId}/measurements`);
    const area = slot(page, "W", "roof_area");
    const row = page.getByTestId("sections-table").locator('tr[data-section="W"]');
    await expect(row).toContainText("the typed report total includes waste");
    await area.getByRole("button", { name: /^Correct/ }).click();
    // The correction starts from the head's "includes waste".
    await expect(area.getByLabel("This total already includes waste")).toBeChecked();
    await area.getByLabel("Roof area, sq ft").fill("2310");
    await area.getByLabel("Why it changes").fill("typo in the report total");
    await area.getByRole("button", { name: "Save correction" }).click();
    await expect(area).toContainText("version 2");
    await expect(row).toContainText("the typed report total includes waste");
    await expect(row).not.toContainText("23.10");
    const s = await sectionView(projectId, w.id);
    expect(s.roofArea.current.value).toMatchObject({ value: "2310", method: "typed_report_total", includesWaste: true, source: "Synthetic report p.2" });
  } finally {
    await ctx.close();
  }
});

test("F6: editing a section's name or layers keeps its pitch source and time", async ({ browser }) => {
  const { projectId, structureId } = await project();
  const a = await section(structureId, { name: "A", pitch: "6.00" });
  const b = await section(structureId, { name: "B", pitch: "7.00", pitchLabel: "entered", pitchSource: "Synthetic report p.3" });
  const { ctx, page } = await signedIn(browser, owner, 4);
  try {
    await page.goto(`/projects/${projectId}/measurements`);
    const cardA = page.locator('article[data-section="A"]');
    await cardA.getByRole("button", { name: "Edit A" }).click();
    await cardA.getByLabel("Layers to tear off").selectOption("2");
    await cardA.getByRole("button", { name: "Save section" }).click();
    await expect(cardA).toContainText("2 layers");
    await expect(cardA).toContainText("synthetic pitch gauge");

    const cardB = page.locator('article[data-section="B"]');
    await cardB.getByRole("button", { name: "Edit B" }).click();
    await cardB.getByLabel("Section name").fill("B renamed");
    await cardB.getByRole("button", { name: "Save section" }).click();
    await expect(page.locator('article[data-section="B renamed"]')).toContainText("Synthetic report p.3");

    // Times compare as instants: the section create returns milliseconds, the measurements read microseconds.
    const ms = (t: string) => new Date(t).getTime();
    const afterA = await sectionView(projectId, a.id);
    expect(afterA).toMatchObject({ layers: 2, pitchLabel: "measured", pitchSource: "synthetic pitch gauge" });
    expect(ms(afterA.pitchAt)).toBe(ms(a.pitchAt));
    const afterB = await sectionView(projectId, b.id);
    expect(afterB).toMatchObject({ name: "B renamed", pitchLabel: "entered", pitchSource: "Synthetic report p.3" });
    expect(ms(afterB.pitchAt)).toBe(ms(b.pitchAt));

    // A real pitch change still records a new reading.
    const cardA2 = page.locator('article[data-section="A"]');
    await cardA2.getByRole("button", { name: "Edit A" }).click();
    await cardA2.getByLabel("Pitch, rise per 12").fill("6.50");
    await cardA2.getByRole("button", { name: "Save section" }).click();
    await expect(cardA2).toContainText("6.50/12");
    const changed = await sectionView(projectId, a.id);
    expect(ms(changed.pitchAt)).toBeGreaterThan(ms(a.pitchAt));
    expect(changed.pitchLabel).toBe("measured");
  } finally {
    await ctx.close();
  }
});

test("F8: edges and counts recover after a partial failure, with no stuck retry", async ({ browser }) => {
  const { projectId } = await project("Garage");
  const { ctx, page } = await signedIn(browser, owner, 5);
  try {
    await page.goto(`/projects/${projectId}/measurements`);
    const form = page.getByRole("form", { name: "Edges and counts on Garage" });
    await form.getByLabel("Eave, feet").fill("40");
    await form.getByLabel("Rake, feet").fill("10");
    await form.getByLabel("Rake, inches").fill("12");
    await form.getByRole("button", { name: "Save edges and counts" }).click();
    await expect(form.getByRole("alert")).toContainText("Inches must be 0 to 11");
    await form.getByLabel("Rake, inches").fill("11");
    await form.getByRole("button", { name: "Save edges and counts" }).click();
    const garage = page.locator('section[data-structure="Garage"]');
    await expect(garage.locator('[data-slot="rake"]')).toContainText("10 ft 11 in");
    await expect(garage.locator('[data-slot="eave"]')).toContainText("40 ft 0 in");
    const v = await call("GET", `/api/projects/${projectId}/measurements`);
    const g = v.body.structures[0];
    expect(g.edges.rake.current.known).toBe(true);
    expect(g.edges.eave.versions).toBe(1);
  } finally {
    await ctx.close();
  }
});

test("F9: after a 409 the screen reloads, so the next save uses the current head or revision", async ({ browser }) => {
  const { projectId, structureId } = await project();
  const c = await section(structureId, { name: "C range", pitch: "6.00" });
  const first = await measure(projectId, { kind: "roof_area", sectionId: c.id, value: "1000", method: "sloped_area_on_roof" });
  const { ctx, page } = await signedIn(browser, owner, 6);
  try {
    await page.goto(`/projects/${projectId}/measurements`);
    const area = slot(page, "C range", "roof_area");
    await expect(area).toContainText("1,000 sq ft");
    // Another device corrects the area and edits the section after this page loaded.
    await measure(projectId, { kind: "roof_area", sectionId: c.id, value: "1010", method: "sloped_area_on_roof", supersedes: first.id, reason: "device B" });
    expect((await call("PATCH", `/api/sections/${c.id}`, { stories: 2, revision: c.revision })).status).toBe(200);

    await area.getByRole("button", { name: /^Correct/ }).click();
    await area.getByLabel("Roof area, sq ft").fill("1020");
    await area.getByLabel("Why it changes").fill("device A");
    await area.getByRole("button", { name: "Save correction" }).click();
    await expect(area.getByRole("alert")).toContainText("already corrected");
    await expect(area).toContainText("Was 1,010 sq ft");
    await area.getByRole("button", { name: "Save correction" }).click();
    await expect(area).toContainText("1,020 sq ft");
    await expect(area).toContainText("version 3");

    const card = page.locator('article[data-section="C range"]');
    await card.getByRole("button", { name: "Edit C range" }).click();
    await card.getByLabel("Layers to tear off").selectOption("2");
    await card.getByRole("button", { name: "Save section" }).click();
    // The section was already reloaded by the 409 above, so this save is current; force a fresh conflict.
    await expect(card).toContainText("2 layers");
    const now = await sectionView(projectId, c.id);
    expect((await call("PATCH", `/api/sections/${c.id}`, { stories: 3, revision: now.revision })).status).toBe(200);
    await card.getByRole("button", { name: "Edit C range" }).click();
    await card.getByLabel("Layers to tear off").selectOption("3");
    await card.getByRole("button", { name: "Save section" }).click();
    await expect(card.getByRole("alert")).toContainText("changed since you read it");
    await card.getByRole("button", { name: "Save section" }).click();
    await expect(card).toContainText("3 stories · 3 layers");
  } finally {
    await ctx.close();
  }
});

test("F11: the header names a cause that leaves a total unknown, not an advisory warning", async ({ browser }) => {
  const { projectId, structureId } = await project();
  const main = await section(structureId, { name: "Main", pitch: "6.00" });
  await measure(projectId, { kind: "plan_area", sectionId: main.id, value: "2236.00", method: "footprint", footprintEdge: "walls" });
  const { ctx, page } = await signedIn(browser, owner, 7);
  try {
    await page.goto(`/projects/${projectId}/measurements`);
    const finding = page.getByTestId("finding");
    await expect(finding).toContainText("The draft quote is incomplete. First cause:");
    await expect(page.getByTestId("warnings")).toContainText("footprint traced at the walls");
    await expect(finding).not.toContainText("footprint traced at the walls");
    await expect(finding).toContainText("QTY-3");
  } finally {
    await ctx.close();
  }
});

test("F21: the totals say what they sum, and a known price is not coloured as a warning", async ({ browser }) => {
  const { projectId, structureId } = await project();
  const a = await section(structureId, { name: "A", pitch: "6.00" });
  const b = await section(structureId, { name: "B", pitch: "8.00" });
  const m = await section(structureId, { name: "M", pitch: "4.00", system: "metal" });
  const e = await section(structureId, { name: "E", pitch: "6.00", layers: null });
  for (const [s, value] of [
    [a, "2500"],
    [b, "1000"],
    [m, "1000"],
    [e, "800"],
  ] as const) {
    await measure(projectId, { kind: "roof_area", sectionId: s.id, value, method: "sloped_area_on_roof" });
  }
  const desk = await signedIn(browser, owner, 8);
  try {
    await desk.page.goto(`/projects/${projectId}/measurements`);
    const foot = desk.page.getByTestId("sections-table").locator("tfoot");
    // Base known for A, B and E ($9,250 + $3,700 + $2,960); B's add-on (PRC-3) and M (metal) are what is missing.
    await expect(desk.page.getByTestId("price-total")).toContainText("$15,910.00 known");
    await expect(desk.page.getByTestId("price-total")).toContainText("cash base, before add-ons");
    await expect(desk.page.getByTestId("price-total")).toContainText("1 not priced");
    await expect(desk.page.getByTestId("price-total")).toContainText("1 add-on unknown");
    await expect(foot).toContainText("priced sq");
  } finally {
    await desk.ctx.close();
  }
  const phone = await signedIn(browser, owner, 9, { width: 390, height: 844 });
  try {
    await phone.page.goto(`/projects/${projectId}/measurements`);
    const list = phone.page.getByTestId("sections-phone");
    await expect(list).toContainText("Known cash base, before add-ons");
    await expect(list).not.toContainText("Known price");
    // E's labor is unknown (layers not recorded) but its price is known: the price keeps the normal colour.
    const priceColour = (name: string) =>
      list.locator(".item", { hasText: new RegExp(`^${name}`) }).locator(".l1.money > span").last().evaluate((el) => getComputedStyle(el).color);
    await expect(list.locator(".item", { hasText: /^E/ })).toContainText("$2,960.00");
    expect(await priceColour("E")).toBe(await priceColour("A"));
  } finally {
    await phone.ctx.close();
  }
});

test("F28: buttons name their section, and focus moves into an inline form and back", async ({ browser }) => {
  const { projectId, structureId } = await project();
  for (const name of ["A", "B"]) {
    const s = await section(structureId, { name, pitch: "6.00" });
    await measure(projectId, { kind: "roof_area", sectionId: s.id, value: "1000", method: "sloped_area_on_roof" });
  }
  const { ctx, page } = await signedIn(browser, owner, 10);
  try {
    await page.goto(`/projects/${projectId}/measurements`);
    await expect(slot(page, "B", "roof_area")).toContainText("1,000 sq ft");
    const names = await page.locator("main button").evaluateAll((all) =>
      all.map((b) => (b.getAttribute("aria-label") ?? b.textContent ?? "").trim()).filter((n) => /^(Correct|Retract|Enter|Leave|Bring)/.test(n)),
    );
    const repeated = names.filter((n, i) => names.indexOf(n) !== i);
    expect(repeated).toEqual([]);

    const correct = slot(page, "A", "roof_area").getByRole("button", { name: /^Correct/ });
    await correct.focus();
    await page.keyboard.press("Enter");
    const form = slot(page, "A", "roof_area").getByRole("form");
    await expect(form).toBeVisible();
    expect(await form.evaluate((f) => f.contains(document.activeElement) && document.activeElement !== document.body)).toBe(true);
    await form.getByRole("button", { name: "Cancel" }).focus();
    await page.keyboard.press("Enter");
    await expect(form).toHaveCount(0);
    await expect(slot(page, "A", "roof_area").getByRole("button", { name: /^Correct/ })).toBeFocused();

    const card = page.locator('article[data-section="A"]');
    await card.getByRole("button", { name: "Edit A" }).focus();
    await page.keyboard.press("Enter");
    await expect(card.getByLabel("Section name")).toBeFocused();
    await card.getByRole("button", { name: "Cancel" }).click();
    await expect(card.getByRole("button", { name: "Edit A" })).toBeFocused();
  } finally {
    await ctx.close();
  }
});

test("F29: at 1440 px a long warnings list does not leave an empty column beside the two-mode panel", async ({ browser }) => {
  const { projectId, structureId } = await project();
  for (const [name, system] of [
    ["A", "asphalt_shingle"],
    ["B", "metal"],
    ["C", null],
    ["D", "asphalt_shingle"],
  ] as const) {
    await section(structureId, { name, pitch: "6.00", system, layers: name === "D" ? 2 : 1 });
  }
  const { ctx, page } = await signedIn(browser, owner, 11, { width: 1440, height: 900 });
  try {
    await page.goto(`/projects/${projectId}/measurements`);
    const twoMode = page.getByTestId("two-mode");
    const warnings = page.getByTestId("warnings");
    await expect(warnings).toBeVisible();
    const a = (await twoMode.boundingBox())!;
    const b = (await warnings.boundingBox())!;
    const sideBySide = Math.abs(a.y - b.y) < 2;
    // Side by side, the shorter panel may not leave more than 300 px of empty column; otherwise they stack.
    if (sideBySide) expect(Math.abs(a.height - b.height)).toBeLessThan(300);
    else expect(b.y).toBeGreaterThanOrEqual(a.y + a.height - 1);
  } finally {
    await ctx.close();
  }
});

test("F32: a known takeoff line shows its order units, and its unit price to the Owner only", async ({ browser }) => {
  const { projectId, structureId } = await project();
  const s = await section(structureId, { name: "A", pitch: "6.00" });
  await measure(projectId, { kind: "roof_area", sectionId: s.id, value: "2500", method: "sloped_area_on_roof" });
  await measure(projectId, { kind: "roof_vent", structureId, count: "4", method: "count" });
  await call("POST", `/api/projects/${projectId}/sold-by`, { userId: estimatorUserId }); // A15: the Estimator sold this job, so the takeoff reads for him
  const product = await call("POST", "/api/pricebook/products", {
    key: randomUUID(),
    recipeLine: "vents",
    packageUnit: "each",
    name: `Synthetic vent ${stamp}`,
    coverage: "1",
    coverageSource: "synthetic test label",
  });
  expect(product.status, JSON.stringify(product.body)).toBe(201);
  expect((await call("POST", `/api/pricebook/products/${product.body.id}/prices`, { key: randomUUID(), price: "17.25", source: "synthetic test entry" })).status).toBe(201);

  const own = await signedIn(browser, owner, 12);
  try {
    await own.page.goto(`/projects/${projectId}/measurements`);
    const takeoff = own.page.getByTestId("takeoff");
    const vents = takeoff.locator("tr", { hasText: "Vents" });
    await expect(vents).toContainText("4 each");
    await expect(vents).toContainText("$17.25");
    await expect(vents).toContainText("$69.00");
    await expect(takeoff.getByRole("columnheader", { name: "Unit price" })).toBeVisible();
  } finally {
    await own.ctx.close();
  }
  const est = await signedIn(browser, estimator, 13);
  try {
    await est.page.goto(`/projects/${projectId}/measurements`);
    const takeoff = est.page.getByTestId("takeoff");
    const vents = takeoff.locator("tr", { hasText: "Vents" });
    await expect(vents).toContainText("4 each");
    await expect(vents).not.toContainText("$");
    await expect(takeoff.getByRole("columnheader", { name: "Unit price" })).toHaveCount(0);
  } finally {
    await est.ctx.close();
  }
});
