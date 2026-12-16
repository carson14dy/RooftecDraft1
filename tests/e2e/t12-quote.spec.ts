import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { type APIRequestContext, type Browser, expect, type Page, request as apiRequest, test } from "@playwright/test";

import { clientFor } from "./addresses";

// T12 on screen (P04; FX06, FX07, FX02), with the real constants (0.5), on the new Quote page (A31a: /projects/:id/quote, the generated Survey2-Quote page).
// The Owner prepares a direct-rate version of the FX06 roof, whose total reads "Unknown" with its reason and never $0.00, and whose Approve button is
// disabled with that reason; a typed final price is approved with no acknowledgment control, its PDF opens as application/pdf with the fingerprint the page
// shows, and acceptance asks for an Acknowledge while a version has no valid-until date. FX07: an approved version keeps $9,250.00 after the
// live inputs move to $9,620.00. The Estimator prepares but sees no Approve, Accept, typed price or internal figures. Crew is sent to the crew page.
// Needs DATABASE_URL.
//
// Parity with the old screen (app/routes/project-quote.tsx and app/components/quote/*, retired by A31a): old locator -> new locator.
//   form "Prepare a version" + "Prepare version N" button         -> button "Prepare version N…", dialog "Prepare version N" (PG-PREP), its button "Prepare version N"
//   [data-mode=cash|final-entered] in the form                    -> the dialog's pricing buttons "Direct rate, cash" / "Typed final price"
//   "Approve version N" button, aria-disabled                      -> button "Approve version N…" (disabled attribute; its reason on the page), P-40 "Approve quote vN"
//   approve-blocked ("Cannot approve")                             -> the blocks list: "Blocks: …" and "Blocked, N reason(s)"
//   approved-note ("Version N approved", floor note)               -> the version's approval line "Approved by <name>, <time>" (the floor note is a warning line on the page: "Warning only: margin floor not checked")
//   detail-total                                                   -> the "Customer total" card and the pill list ("$12,500.00" / "Unknown")
//   doc-preview                                                    -> the "What the customer will see" card (its lines are the stored document's)
//   document-hash + open-pdf                                       -> "Stored copy. Fingerprint abcd…wxyz is bound to version N." and the link ending /document.pdf
//   accept-form / accept-blocked / bound-hash                      -> button "Record acceptance…" (disabled, with its reason) and dialog "Record acceptance of version N" (PG-ACC)
//   versions-table (tr[data-version])                              -> the version list: buttons "Version N, <state>, …"
//   finding                                                        -> the blocks line and the "Blocked, N reason(s)" pill; the new page has no one-line finding
//   version-warnings (Area not measured, Price-hold days unset)    -> the price-hold line "The price-hold days are not set (CLK-10)…" and the blocks line; the page draws no per-warning list
//   supersede-warning                                              -> the prepare dialog's notice "Preparing version N means version M can no longer be accepted."
//   unprintable advice                                             -> the customer preview card names it; approving shows the server's refusal on P-40
//   estimator-note, version-actions, version-internal              -> absence of "Approve version N…", the typed-price fold and the labor/internal rows
// No counterpart on the new page, kept out on purpose: overhead-refused ("Company maximum unset (PRC-8)": the prepare dialog has no overhead override),
// the Estimator note, and the 48 px control size at 390 px (the design's own sizes, held by the pixel gate and the canvas checks; the sideways-scroll check stays).
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ mode: "serial", timeout: 120_000 });

// Each signed-in browser gets its own client address, as behind the production proxy, so sign-in rate limits
// never couple these tests to each other, to other files or to a re-run against the same server.
const client = clientFor("t12-quote");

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


const dialog = (page: Page, name: RegExp | string) => page.getByRole("dialog", { name });
const validUntil = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);

async function prepare(page: Page, n: number, fill?: (sheet: ReturnType<typeof dialog>) => Promise<void>) {
  await page.getByRole("button", { name: `Prepare version ${n}…` }).click();
  const sheet = dialog(page, `Prepare version ${n}`);
  await fill?.(sheet);
  await sheet.getByRole("button", { name: `Prepare version ${n}`, exact: true }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole("heading", { name: `Quote, version ${n}` })).toBeVisible();
}

test("FX06: an unknown total reads Unknown and asks for an acknowledgement; a typed price is approved with no acknowledgment, and its PDF opens", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 3);
  try {
    await page.goto(quotePath(fx06));
    await expect(page.getByRole("button", { name: "Prepare version 1…" })).toBeVisible();
    await expect(page.locator("main")).not.toContainText("$0.00");
    await page.getByRole("button", { name: "Prepare version 1…" }).click();
    const sheet = dialog(page, "Prepare version 1");
    await expect(sheet.getByRole("button", { name: "Direct rate, cash" })).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Typed final price" })).toBeVisible();
    await sheet.getByRole("button", { name: "Prepare version 1", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Quote, version 1" })).toBeVisible();
    const main = page.locator("main");
    // The live draft's direct-rate total is unknown (the garage is not measured); it never reads $0.00.
    await expect(main).toContainText("Customer total");
    await expect(main).toContainText("Unknown");
    await expect(main).toContainText("Blocks: not priced: G garage (area not measured)");
    await expect(main).toContainText("Blocked, 1 reason");
    // The floor is named as a note, never a block (A5).
    await expect(main).toContainText("Warning only: margin floor not checked. It never blocks.");
    const approve = page.getByRole("button", { name: "Approve version 1…" });
    // An unknown total no longer switches Approve off (2026-12-16): the server answers 409 acknowledge_required and the page shows the Acknowledge.
    // Nothing is clicked here; the approval itself is covered by tests/integration/gates2-quotes.test.ts.
    await expect(approve).toBeEnabled();
    await expect(main.getByText(/^Approved by /)).toHaveCount(0);
    // The customer preview prints "not set" for the unknown total, never 0.00, and no warning text.
    await expect(main).toContainText("Total: not set");
    await expect(main).toContainText("G garage: asphalt shingles, area not measured, pitch 4.00/12");
    await expect(main).toContainText("The price-hold days are not set (CLK-10)");
    await expect(main).not.toContainText(/(?<![\d.,])0\.00(?!\d)/);
    await expect(main).not.toContainText("$0.00");
    await expect(page.getByRole("checkbox")).toHaveCount(0);

    // A typed final price (PRC-11): the fold under the approve button; it prepares a version and approves it, with the date typed on it.
    await page.getByRole("button", { name: "Or set a final price yourself…" }).click();
    await page.locator("#pg-f-price").fill("12500.00");
    await page.locator("#pg-f-until").fill(validUntil);
    await page.getByRole("button", { name: "Approve with this price…" }).click();
    const confirm = dialog(page, "Approve a typed price?");
    await expect(confirm).toContainText("$12,500.00");
    await confirm.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(confirm).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Quote, version 2" })).toBeVisible();
    await expect(main.getByText(/^Approved by /).first()).toBeVisible();
    await expect(main).toContainText("$12,500.00");
    await expect(main).toContainText("Total: $12,500.00");
    await expect(main).toContainText(/Dated: [A-Z][a-z]+ \d{1,2}, \d{4}/);
    await expect(main).toContainText("Price valid until");
    await expect(page.getByRole("checkbox")).toHaveCount(0);
    // Version 1 is superseded; the list says so.
    await expect(page.getByRole("button", { name: /^Version 1, Superseded/ })).toBeVisible();

    // The PDF opens as application/pdf, with the fingerprint the page shows.
    const shown = /Fingerprint ([0-9a-f]{4})…([0-9a-f]{4}) is bound to version 2/.exec(await main.innerText())!;
    const href = await page.locator('a[href$="/document.pdf"]').first().getAttribute("href");
    const pdf = await page.request.get(href!);
    expect(pdf.status()).toBe(200);
    expect(pdf.headers()["content-type"]).toBe("application/pdf");
    const sha = pdf.headers()["x-rooftec-document-sha256"]!;
    expect(sha.startsWith(shown[1]!) && sha.endsWith(shown[2]!)).toBe(true);
    expect((await pdf.body()).subarray(0, 5).toString("latin1")).toBe("%PDF-");

    // Acceptance is bound to that hash: the dialog records it. A version with no valid-until date asks for an Acknowledge (2026-12-16).
    await page.getByRole("button", { name: "Record acceptance…" }).click();
    const accept = dialog(page, /Record acceptance of version 2/);
    await expect(accept).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(accept).toHaveCount(0);
    const v2 = (await call("GET", `/api/projects/${fx06}/quote`)).body.versions.at(-1);
    expect(v2).toMatchObject({ number: 2, state: "approved", documentSha256: sha });
    const v3 = (await call("POST", `/api/projects/${fx06}/quote-versions`, { idempotencyKey: randomUUID(), expectedHeadVersionId: v2.id, pricing: { mode: "final-entered", total: "13000.00" } })).body.version;
    const d3 = (await call("GET", `/api/quote-versions/${v3.id}`)).body;
    expect((await call("POST", `/api/quote-versions/${v3.id}/approve`, { revision: d3.version.revision, snapshotSha256: d3.hashes.snapshotSha256 })).status).toBe(200);
    await page.reload();
    // No valid-until date no longer switches acceptance off (Carson, 2026-12-16): the page says it asks for an Acknowledge, and the press goes through.
    await expect(page.getByRole("button", { name: "Record acceptance…" })).toBeEnabled();
    await expect(main).toContainText("This version has no valid-until date. Recording its acceptance asks you to acknowledge that.");
    const held = (await call("GET", `/api/projects/${fx06}/quote`)).body.versions.at(-1);
    expect(held).toMatchObject({ number: 3, state: "approved", validUntil: { known: false, reason: "unset (CLK-10)" } });
    await page.getByRole("button", { name: "Record acceptance…" }).click();
    const accept3 = dialog(page, /Record acceptance of version 3/);
    await accept3.getByRole("button", { name: "Signed paper" }).click();
    await accept3.getByRole("button", { name: "Record acceptance", exact: true }).click();
    const ack = dialog(page, "Record acceptance");
    await expect(ack).toContainText("CLK-10");
    await expect((await call("GET", `/api/projects/${fx06}/quote`)).body.versions.at(-1)).toMatchObject({ number: 3, state: "approved" });
    await ack.getByRole("button", { name: "Acknowledge" }).click();
    await expect(ack).toHaveCount(0);
    await expect((await call("GET", `/api/projects/${fx06}/quote`)).body.versions.at(-1)).toMatchObject({ number: 3, state: "accepted", validUntil: { known: false } });
    await expect(main).not.toContainText("$0.00");
  } finally {
    await ctx.close();
  }
});

test("FX07: an approved version keeps $9,250.00 after the live inputs move to $9,620.00", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 4);
  try {
    await page.goto(quotePath(fx07));
    await prepare(page, 1);
    const main = page.locator("main");
    await expect(main).toContainText("$9,250.00");
    await page.getByRole("button", { name: "Approve version 1…" }).click();
    const ap = dialog(page, /Approve quote v1/);
    await ap.locator("#kit-f-until").fill(validUntil);
    await ap.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(ap).toHaveCount(0);
    await expect(main.getByText(/^Approved by /).first()).toBeVisible();
    // The stored copy's fingerprint shows once the approval's document is stored and the page has reloaded: wait for it rather than read the text at once.
    await expect(main).toContainText(/Fingerprint [0-9a-f]{4}…[0-9a-f]{4}/);
    const hash = /Fingerprint ([0-9a-f]{4}…[0-9a-f]{4})/.exec(await main.innerText())![1];
    await expect(main).toContainText("House, A main: asphalt shingles, 15.00 squares, pitch 6.00/12");

    // The live roof moves: A is re-measured at 1600 sq ft.
    await area(fx07, fx07SectionA, "1600", fx07AreaA);
    const live = await call("GET", `/api/projects/${fx07}/draft-quote`);
    expect(JSON.stringify(live.body)).toContain("9620.00");
    await page.reload();
    await expect(main).toContainText("$9,250.00");
    await expect(main).toContainText("Prepared");
    await expect(main).toContainText("Total $9,250.00");
    await expect(main).toContainText(`Fingerprint ${hash}`);
    await expect(main).toContainText("15.00 squares");
    await expect(main).not.toContainText("16.00 squares");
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
    await prepare(page, 1, async (sheet) => {
      await sheet.getByLabel("More lines, one per line").fill("Owner\u2019s gutters \u2013 front");
    });
    const main = page.locator("main");
    const advice = 'Roof section 1 ("House, A ? main") holds "\u2192" (U+2192): correct the structure or section name on Measurements, then prepare a new version.';
    await expect(main).toContainText(advice);
    // The page's own blocked list is the engine's `approvable` reasons; the unprintable text is named in the customer preview, and the server's refusal reaches P-40.
    await page.getByRole("button", { name: "Approve version 1…" }).click();
    const ap = dialog(page, /Approve quote v1/);
    await ap.locator("#kit-f-until").fill(validUntil);
    await ap.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(ap).toContainText("U+2192");
    await page.keyboard.press("Escape");
    await expect(main.getByText(/^Approved by /)).toHaveCount(0);
    await expect(main).toContainText("House, B\u2019s rear: asphalt shingles, 10.00 squares, pitch 5.00/12");
    await expect(main).toContainText("Owner\u2019s gutters \u2013 front");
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
    await expect(page.getByRole("button", { name: "Prepare version 2…" })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Approve/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Or set a final price yourself…" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Record acceptance…" })).toHaveCount(0);
    await page.getByRole("button", { name: "Prepare version 2…" }).click();
    const sheet = dialog(page, "Prepare version 2");
    await expect(sheet.getByRole("button", { name: "Typed final price" })).toHaveCount(0);
    await expect(sheet.getByRole("button", { name: "Cost-derived" })).toHaveCount(0);
    await expect(sheet.getByText("Internal adjustments, Owner only")).toHaveCount(0);
    await sheet.getByRole("button", { name: "Direct rate, insurance" }).click();
    await sheet.getByRole("button", { name: "Prepare version 2", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Quote, version 2" })).toBeVisible();
    const main = page.locator("main");
    await expect(main).toContainText("$10,920.00");
    await expect(main).toContainText(/Waiting for approval|Sent for approval/);
    await expect(page.getByRole("button", { name: /^Approve/ })).toHaveCount(0);
    await expect(main).not.toContainText("Labor, internal");
    await expect(main).not.toContainText("$0.00");
  } finally {
    await ctx.close();
  }
});

test("at 1440 and 390 px the Quote page does not scroll sideways, for a returned, a superseded and a current version", async ({ browser }) => {
  // Its own versions, so it runs alone (review F41): v1 returned, v2 a typed $12,500.00 approved and then superseded, v3 a current draft.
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
      expect((quote.body.versions as { state: string; superseded: boolean }[]).map((v) => `${v.state}${v.superseded ? ", superseded" : ""}`)).toEqual(["returned, superseded", "approved, superseded", "draft"]);
      for (const v of quote.body.versions as { id: string; number: number }[]) {
        await page.goto(`${quotePath(p.projectId)}?version=${v.id}`);
        await expect(page.getByRole("heading", { name: `Quote, version ${v.number}` })).toBeVisible();
        const m = await layout(page);
        expect(m.scrollWidth, `version ${v.number} at ${viewport.width} px scrolls sideways`).toBeLessThanOrEqual(m.clientWidth);
        expect(m.controls).toBeGreaterThan(10);
      }
      await expect(page.getByRole("button", { name: /^Version 2, Superseded/ })).toBeVisible();
      await expect(page.locator("main")).toContainText("Total $12,500.00");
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
