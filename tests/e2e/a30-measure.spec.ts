import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";

import { type APIRequestContext, type Browser, expect, type Page, request as apiRequest, test } from "@playwright/test";
import pg from "pg";

// A30: /projects/:id/measure draws the job's measurements and inspection from its own data.
//   * The Owner records a section through the page and sees it (Add structure, Add section, the row).
//   * A section with only a draft area shows the draft beside, and its customer price reads unknown (a draft is never priced).
//   * After a version is accepted the lock card shows with the change-order copy, and no edit control is drawn.
//   * Jaran (General contractor): on a job not assigned to him the page reads, with no Customer price column and no Add photo;
//     on his assigned job he links a photo and records a hidden condition, and no measurement edit control appears.
// Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ mode: "serial", timeout: 120_000 });
test.use({ actionTimeout: 10_000 });

const RUN = 1 + Math.floor(Math.random() * 250);
const client = (n: number) => ({ "x-forwarded-for": `10.97.${n}.${RUN}` });
const stamp = Date.now();

interface Login {
  email: string;
  password: string;
}

let baseURL = "";
let owner: Login;
let jaran: Login;
let ownerApi: APIRequestContext;
let db: pg.Pool;
let companyId = "";
let emptyJob = "";
let draftJob = "";
let lockedJob = "";
let jaranFree = "";
let jaranOwn = "";
let jaranOpen = "";
let jaranLockedFree = "";
let wasteJob = "";
let wasteSection = "";

async function ok(method: "GET" | "POST" | "PATCH", path: string, data?: unknown, expected = 201) {
  const res = await ownerApi.fetch(path, { method, data });
  const body = await res.json();
  expect(res.status(), `${method} ${path}: ${JSON.stringify(body)}`).toBe(expected);
  return body;
}

let n = 0;
async function newJob(label: string): Promise<string> {
  n += 1;
  const created = await ok("POST", "/api/projects", {
    idempotencyKey: randomUUID(),
    workType: "replacement",
    leadSource: "referral",
    nextAction: "Inspect the roof",
    nextActionDue: "2026-12-20",
    property: { addressLine: `${900 + n} ${label} Ave`, city: "Sioux Falls", lat: 43.5 + n / 1000, lng: -96.7, locationSource: "manual_pin" },
  });
  return created.project.id as string;
}

/** A job with one structure and one section, pitch 6/12, and (when `sqft` is given) a measured area. */
async function roofedJob(label: string, sqft?: string): Promise<{ projectId: string; sectionId: string }> {
  const projectId = await newJob(label);
  const m = await ok("GET", `/api/projects/${projectId}/measurements`, undefined, 200);
  const house = (await ok("POST", `/api/properties/${m.property.id}/structures`, { name: "House", kind: "house" })).id as string;
  const sectionId = (await ok("POST", `/api/structures/${house}/sections`, { name: "Main roof", pitch: "6.00", pitchLabel: "measured", pitchSource: "synthetic pitch gauge", stories: 1, layers: 1, system: "asphalt_shingle" })).id as string;
  if (sqft) await ok("POST", `/api/projects/${projectId}/measurements`, { kind: "roof_area", sectionId, value: sqft, method: "sloped_area_on_roof", source: "synthetic tape" });
  return { projectId, sectionId };
}

/** In the test database only: synthetic price-hold days and a valid-until day on a version, which CLK-10 (unset) never gives. */
async function syntheticValidUntil(versionId: string) {
  const c = await db.connect();
  try {
    await c.query("begin");
    await c.query("set local session_replication_role = replica");
    await c.query("update estimate_version set hold_days = 30, valid_until = (now() at time zone 'America/Chicago')::date + 30 where id = $1", [versionId]);
    await c.query("commit");
  } catch (error) {
    await c.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    c.release();
  }
}

/** A measured job with an approved and then accepted quote version: the measured values are locked. */
async function acceptedJob(label: string): Promise<string> {
  const { projectId } = await roofedJob(label, "2500");
  const v = (await ok("POST", `/api/projects/${projectId}/quote-versions`, { idempotencyKey: randomUUID(), expectedHeadVersionId: null, pricing: { mode: "final-entered", total: "9250.00" } })).version as { id: string };
  const d = await ok("GET", `/api/quote-versions/${v.id}`, undefined, 200);
  await ok("POST", `/api/quote-versions/${v.id}/approve`, { revision: d.version.revision, snapshotSha256: d.hashes.snapshotSha256 }, 200);
  await syntheticValidUntil(v.id);
  const listed = (await ok("GET", `/api/projects/${projectId}/quote`, undefined, 200)).versions.at(-1) as { id: string; revision: number; documentSha256: string };
  await ok("POST", `/api/quote-versions/${listed.id}/accept`, { revision: listed.revision, documentSha256: listed.documentSha256, idempotencyKey: randomUUID(), method: "signed_paper", note: "Synthetic: signed paper." }, 200);
  return projectId;
}

/** One synced photo on the job, uploaded by the Owner. */
async function syncedPhoto(projectId: string, stage = "before_work"): Promise<string> {
  const bytes = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2_000, n + 3)]);
  const id = randomUUID();
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  await ok("POST", "/api/photos", { id, projectId, stage, capturedAt: new Date().toISOString(), mime: "image/jpeg", sizeBytes: bytes.length, sha256 });
  const up = await ownerApi.put(`/api/photos/${id}/content`, { headers: { "content-type": "application/octet-stream", "content-range": `bytes 0-${bytes.length - 1}/${bytes.length}` }, data: bytes });
  expect((await up.json()).state).toBe("synced");
  return id;
}

test.beforeAll(async ({ baseURL: base }) => {
  baseURL = base!;
  db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  owner = { email: `a30-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", `E2E A30 Roofing ${stamp}`, "--email", owner.email, "--name", "A30 Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  ownerApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(2) } });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  companyId = (await db.query<{ id: string }>("select id from company where name = $1", [`E2E A30 Roofing ${stamp}`])).rows[0]!.id;

  jaran = { email: `a30-jaran-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-gc` };
  const invited = await ok("POST", "/api/members", { email: jaran.email, name: "Jaran Tester", role: "general_contractor" });
  expect((await anon.post("/api/auth/reset-password", { data: { token: invited.setPasswordToken, newPassword: jaran.password } })).ok()).toBe(true);
  await anon.dispose();

  emptyJob = await newJob("Empty");
  const draft = await roofedJob("Draft");
  draftJob = draft.projectId;
  await db.query("insert into section_draft_value (company_id, section_id, kind, value, label, source, produced_at) values ($1, $2, 'roof_area', 1300, 'draft', 'synthetic lidar draft', now())", [companyId, draft.sectionId]);
  lockedJob = await acceptedJob("Locked");
  jaranFree = (await roofedJob("Free", "1800")).projectId;
  await syncedPhoto(jaranFree);
  jaranOwn = await acceptedJob("Assigned");
  await syncedPhoto(jaranOwn);
  await syncedPhoto(jaranOwn, "inspection");
  await ok("POST", `/api/projects/${jaranOwn}/gc-assignment`, { membershipId: invited.member.id }, 201);
  // An UNLOCKED job assigned to him (his checklist photos), and a LOCKED job that is not (the lock card with no way to report or add a photo).
  jaranOpen = (await roofedJob("Open", "1500")).projectId;
  await syncedPhoto(jaranOpen);
  await ok("POST", `/api/projects/${jaranOpen}/gc-assignment`, { membershipId: invited.member.id }, 201);
  jaranLockedFree = await acceptedJob("LockedFree");
  await syncedPhoto(jaranLockedFree);
  // A section whose area is a typed report total that includes waste (the old F2).
  const waste = await roofedJob("Waste");
  wasteJob = waste.projectId;
  wasteSection = waste.sectionId;
  await ok("POST", `/api/projects/${wasteJob}/measurements`, { kind: "roof_area", sectionId: wasteSection, value: "2300", method: "typed_report_total", includesWaste: true, source: "Synthetic report p.2" });
});

test.afterAll(async () => {
  await ownerApi?.dispose();
  await db?.end();
});

async function signedIn(browser: Browser, who: Login, k: number, viewport = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ baseURL, viewport, deviceScaleFactor: 1, extraHTTPHeaders: client(k) });
  const res = await ctx.request.post("/api/auth/sign-in/email", { data: who, headers: { origin: baseURL } });
  expect(res.ok(), `sign-in ${res.status()}`).toBe(true);
  const page = await ctx.newPage();
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  return { ctx, page };
}

const measure = (id: string) => `/projects/${id}/measure`;
const rowOf = (page: Page, name: string) => page.locator("tr", { hasText: name }).first();

test("the Owner records a structure and a section through the page and sees them", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 3);
  try {
    await page.goto(measure(emptyJob));
    await expect(page.getByRole("heading", { name: /^Sections · P-/ })).toBeVisible();
    await page.getByRole("button", { name: "Add structure…" }).first().click();
    const str = page.getByRole("dialog", { name: /structure/i });
    await str.locator("#pg-f-name").fill("House");
    await str.locator("#pg-f-kind").getByRole("button", { name: "House", exact: true }).click();
    await str.getByRole("button", { name: "Save", exact: true }).click();
    await expect(str).toHaveCount(0);

    // First use: the structure is saved but has no section yet, so the page offers Add section in its first-use panel.
    await page.locator(".kit-panel").getByRole("button", { name: "Add section", exact: true }).click();
    const sec = page.getByRole("dialog").filter({ has: page.locator("#pg-f-name") });
    await sec.locator("#pg-f-name").fill("Main roof");
    await sec.locator("#pg-f-struct").getByRole("button", { name: /House/ }).click();
    await sec.locator("#pg-f-rise").fill("6");
    await sec.locator("#pg-f-sqft").fill("2500");
    await sec.locator("#pg-f-stories").fill("1");
    await sec.locator("#pg-f-layers").fill("1");
    await sec.getByRole("button", { name: "Save", exact: true }).click();
    await expect(sec).toHaveCount(0);

    const row = rowOf(page, "Main roof");
    await expect(row).toContainText("6.00/12");
    await expect(row).toContainText("25.00");
    await expect(row).toContainText("measured");
    await expect(row).toContainText("A30 Owner");
    // The record is kept: a reload reads it back from the server.
    await page.reload();
    await expect(rowOf(page, "Main roof")).toContainText("25.00");
  } finally {
    await ctx.close();
  }
});

test("a section with only a draft area shows the draft beside and an unknown customer price, never a draft price", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 4);
  try {
    await page.goto(measure(draftJob));
    const row = rowOf(page, "Main roof");
    await expect(row).toContainText("13.00");
    await expect(row).toContainText("draft · internal only");
    await expect(row).toContainText("unknown · not measured");
    await expect(row).not.toContainText("$");
    await expect(page.getByRole("columnheader", { name: "Customer price" })).toBeVisible();
    await expect(page.locator("main")).not.toContainText("$0.00");
  } finally {
    await ctx.close();
  }
});

test("after a version is accepted the lock card shows the change-order copy and no edit control is drawn", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 5);
  try {
    await page.goto(measure(lockedJob));
    await expect(page.getByText("A change goes through a change order.").first()).toBeVisible();
    await expect(page.getByText(/Measured values behind version 1 are locked/)).toBeVisible();
    await expect(page.getByRole("link", { name: "Open Quote v1" })).toBeVisible();
    // The Owner reads the amounts on this same job (Jaran's lock card, below, has none).
    // (The server writes a dollar amount as digits, "9250.00", so the amount itself is what is looked for.)
    await expect(page.locator("main")).toContainText("9250.00");
    await expect(page.getByRole("button", { name: "Add section…" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Add structure…" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Edit / })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^More for / })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Edit edges and counts…" })).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});

test("Jaran on a job not assigned to him reads it: no Customer price column, no Add photo, no edit", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, jaran, 6);
  try {
    await page.goto(measure(jaranFree));
    await expect(page.getByRole("heading", { name: /^Sections · P-/ })).toBeVisible();
    await expect(rowOf(page, "Main roof")).toContainText("18.00");
    await expect(page.getByRole("columnheader", { name: "Customer price" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Add photo/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Add section…" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Edit / })).toHaveCount(0);
    await expect(page.locator("main")).not.toContainText("$");
  } finally {
    await ctx.close();
  }
});

test("Jaran on his assigned job records a hidden condition with a photo and links one, with no measurement edit control", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, jaran, 7);
  try {
    await page.goto(measure(jaranOwn));
    await expect(page.getByText("A change goes through a change order.").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Add section…" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Edit / })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Add photo, P-", exact: false })).toBeVisible();
    await expect(page.getByText("No hidden condition recorded.")).toBeVisible();

    await page.getByRole("button", { name: "Record a hidden condition…" }).click();
    const hc = page.getByRole("dialog").filter({ has: page.locator("#pg-hcs-h") });
    await expect(hc).toBeVisible();
    await hc.getByRole("button", { name: "Soft decking" }).click();
    await hc.locator("#pg-f-n").fill("2");
    await hc.getByRole("button", { name: /Add a photo|Add photos/ }).first().click();
    const picker = page.getByRole("dialog", { name: "Choose photos of the job" });
    await picker.getByRole("group", { name: "The job's photos" }).getByRole("button").first().click();
    await picker.getByRole("button", { name: "Use these photos" }).click();
    await hc.getByRole("button", { name: "Save", exact: true }).click();
    await expect(hc).toHaveCount(0);
    await expect(page.getByText("Soft decking").first()).toBeVisible();
    await expect(page.getByText(/Recorded by Jaran Tester · 1 photo/)).toBeVisible();

    // Add photo on the lock card links a second photo to the hidden condition.
    await page.getByRole("button", { name: /^Add photo, P-/ }).click();
    const link = page.getByRole("dialog", { name: "Add a photo from the job" });
    await link.getByRole("group", { name: "The job's photos" }).getByRole("button").nth(1).click();
    await link.getByRole("button", { name: "Link this photo" }).click();
    await expect(link).toHaveCount(0);
    await expect(page.getByText(/Recorded by Jaran Tester · 2 photos/)).toBeVisible();
    await expect(page.locator("main")).not.toContainText("$");
    await expect(page.locator("main")).not.toContainText("9250");
    await expect(page.getByRole("button", { name: "Add section…" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Edit / })).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});

test("correcting a typed report total that includes waste keeps 'includes waste' (through the page, not priced as net squares)", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 8);
  try {
    await page.goto(measure(wasteJob));
    const row = rowOf(page, "Main roof");
    await expect(row).not.toContainText("23.00");
    await page.getByRole("button", { name: "More for Main roof" }).click();
    await page.getByRole("menuitem", { name: "Correct a value…" }).click();
    const cor = page.getByRole("dialog").filter({ has: page.locator("#pg-cor-h") });
    await expect(cor).toContainText("includes waste");
    await cor.locator("#pg-f-val").fill("23.10");
    await cor.locator("#pg-f-why").fill("typo in the report total");
    await cor.getByRole("button", { name: "Save the correction" }).click();
    await expect(cor).toHaveCount(0);
    const m = await ok("GET", `/api/projects/${wasteJob}/measurements`, undefined, 200);
    const sec = m.structures[0].sections.find((x: { id: string }) => x.id === wasteSection);
    expect(sec.roofArea.current.value).toMatchObject({ value: "2310", method: "typed_report_total", includesWaste: true, source: "Synthetic report p.2" });
    expect(sec.roofArea.versions).toBe(2);
    // Still a total with waste in it: no net squares are shown or priced from it.
    await expect(rowOf(page, "Main roof")).not.toContainText("23.10");
  } finally {
    await ctx.close();
  }
});

test("a first typed report total can be marked as including waste on the add-section sheet (Carson, 2026-12-10): stored with includes_waste, shown as 'includes waste'", async ({ browser }) => {
  const typed = await roofedJob("TypedWaste");
  const { ctx, page } = await signedIn(browser, owner, 9);
  try {
    await page.goto(measure(typed.projectId));
    await page.getByRole("button", { name: /^Add section/ }).first().click();
    const sec = page.getByRole("dialog").filter({ has: page.locator("#pg-f-name") });
    // Not offered for a gauge area.
    await expect(sec.locator("#pg-f-waste")).toHaveCount(0);
    await sec.locator("#pg-f-name").fill("Rear roof");
    await sec.locator("#pg-f-struct").getByRole("button", { name: /House/ }).click();
    await sec.locator("#pg-f-rise").fill("5");
    await sec.getByRole("button", { name: "Typed from a report" }).click();
    await sec.locator("#pg-f-sqft").fill("2100");
    const box = sec.getByLabel("This total includes waste");
    await expect(box).not.toBeChecked();
    await box.check();
    await expect(box).toBeChecked();
    await sec.getByRole("button", { name: "Save", exact: true }).click();
    await expect(sec).toHaveCount(0);
    const m = await ok("GET", `/api/projects/${typed.projectId}/measurements`, undefined, 200);
    const rear = m.structures[0].sections.find((x: { name: string }) => x.name === "Rear roof");
    expect(rear.roofArea.current.value).toMatchObject({ value: "2100", method: "typed_report_total", includesWaste: true });
    const stored = await db.query("select includes_waste from measurement where project_id = $1 and section_id = $2 and kind = 'roof_area'", [typed.projectId, rear.id]);
    expect(stored.rows).toEqual([{ includes_waste: true }]);
    await page.getByRole("button", { name: "More for Rear roof" }).click();
    await page.getByRole("menuitem", { name: "Correct a value…" }).click();
    await expect(page.getByRole("dialog").filter({ has: page.locator("#pg-cor-h") })).toContainText("includes waste");
  } finally {
    await ctx.close();
  }
});

test("Jaran on an UNLOCKED job assigned to him links a photo to a checklist line, with no measurement edit control", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, jaran, 9);
  try {
    await page.goto(measure(jaranOpen));
    await expect(page.getByRole("heading", { name: /^Sections · P-/ })).toBeVisible();
    await expect(page.getByText("A change goes through a change order.")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Add section…" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Add structure…" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Edit / })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^More for / })).toHaveCount(0);
    // The checklist's own Add photo (the lock card's name ends in the job number).
    await page.getByRole("button", { name: /^Add photo, (?!P-)/ }).first().click();
    const link = page.getByRole("dialog", { name: "Add a photo from the job" });
    // The picker words the stage, and names a person or nobody: no stored key, no id.
    await expect(link).toContainText("Before work");
    await expect(link).not.toContainText("before_work");
    await expect(link).not.toContainText(/[0-9a-f]{8}-[0-9a-f]{4}-/);
    await link.getByRole("group", { name: "The job's photos" }).getByRole("button").first().click();
    await link.getByRole("button", { name: "Link this photo" }).click();
    await expect(link).toHaveCount(0);
    const v = await ok("GET", `/api/projects/${jaranOpen}/inspection`, undefined, 200);
    expect(v.checklist.flatMap((l: { photos: unknown[] }) => l.photos)).toHaveLength(1);
    // The server refuses his measurement writes, whatever the page draws.
    const api = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(10) } });
    expect((await api.post("/api/auth/sign-in/email", { data: jaran })).ok()).toBe(true);
    for (const job of [jaranOpen, jaranOwn]) {
      const w = await api.post(`/api/projects/${job}/measurements`, { data: { key: randomUUID(), kind: "roof_area", sectionId: randomUUID(), value: "1500", method: "sloped_area_on_roof", source: "synthetic" } });
      expect(w.status(), await w.text()).toBe(403);
    }
    await api.dispose();
  } finally {
    await ctx.close();
  }
});

test("Jaran on a LOCKED job not assigned to him reads the lock card: no price, no hidden-condition button, no Add photo", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, jaran, 11);
  try {
    await page.goto(measure(jaranLockedFree));
    await expect(page.getByText("A change goes through a change order.").first()).toBeVisible();
    await expect(page.getByRole("button", { name: /Record a hidden condition/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Add photo/ })).toHaveCount(0);
    // The Owner's lock card on the same kind of job carries the amounts (above); his has none.
    await expect(page.locator("main")).toContainText("25.00 billable squares");
    await expect(page.locator("main")).not.toContainText("$");
    await expect(page.locator("main")).not.toContainText("9250");
  } finally {
    await ctx.close();
  }
});
