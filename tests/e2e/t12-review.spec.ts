import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { type APIRequestContext, type Browser, expect, type Page, request as apiRequest, test } from "@playwright/test";

import { clientFor } from "./addresses";

// T12 review regressions on the Quote screen, on the new Quote page (A31a): after Prepare got no answer, an unchanged retry replays the version that
// request made and an edited retry is not stuck on "key already used" (F7); a 409 on Approve stays on screen when the page was opened without ?version
// (F10); approving offline says nothing was saved (F29); a refused extra line is named by the sheet's own words (F31); a 409 on Return stays on screen
// (F10); and the acceptance dialog sends the bound hash and shows the server's answer (F40).
// Synthetic roofs and people only. Needs DATABASE_URL.
//
// Old locator -> new locator:
//   form "Prepare a version"                      -> dialog "Prepare version N" (button "Prepare version N…" opens it)
//   [data-mode=final-entered], "Typed final price, dollars" -> the dialog's button "Typed final price" and field "Typed final price ($)"
//   form alert (prepare)                          -> the dialog's alert (#pg-pr-err)
//   version-detail[data-version], detail-total    -> heading "Quote, version N" and the "Customer total" card
//   versions-table tr[data-version]               -> the version list: buttons "Version N, <state>, …" and the line "Prepared … · Total $…"
//   button "Approve version N" + form alert       -> button "Approve version N…", P-40 "Approve quote vN" and its note line (the server's refusal)
//   action-refused, superseded-note               -> the refusal on the open sheet or dialog, and the list's "Superseded" pill
//   "Return to the estimator" fold + Why          -> button "Return to <name>…" and the K6 dialog "Return version N" with its reason box
//   accept-form, bound-hash, Evidence, Note       -> dialog "Record acceptance of version N" (PG-ACC): "How the customer accepted" buttons and an optional note
// No counterpart, dropped on purpose: F30 (the phone's actions before the preview, the wide screen's right-hand rail): the new page's layout is the pinned
// design's, held by the pixel gate and the canvas checks; and the accept note being required (the new dialog's note is optional: the way is kept in the record).
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ mode: "serial", timeout: 120_000 });

const client = clientFor("t12-review");

interface Login {
  email: string;
  password: string;
}

let baseURL = "";
let owner: Login;
let ownerApi: APIRequestContext;
let stamp = 0;
let projects = 0;

async function ok(method: "GET" | "POST" | "PATCH", path: string, data?: unknown, expected = 201) {
  const res = await ownerApi.fetch(path, { method, data });
  const body = await res.json();
  expect(res.status(), `${method} ${path}: ${JSON.stringify(body)}`).toBe(expected);
  return body;
}

/** A Project with FX07's roof: A 1500 sq ft at 6/12 and B 1000 sq ft at 5/12, 25.00 squares, $9,250.00 cash. */
async function roof(): Promise<string> {
  projects += 1;
  const created = await ok("POST", "/api/projects", {
    idempotencyKey: randomUUID(),
    workType: "replacement",
    leadSource: "referral",
    nextAction: "Quote",
    nextActionDue: "2026-11-20",
    property: { addressLine: `${(stamp % 1000) * 10 + projects} Review Quote Ave`, city: "Sioux Falls", lat: 43.53 + projects / 1000, lng: -96.72, locationSource: "manual_pin" },
  });
  const projectId = created.project.id as string;
  const propertyId = (await ok("GET", `/api/projects/${projectId}/measurements`, undefined, 200)).property.id as string;
  const house = (await ok("POST", `/api/properties/${propertyId}/structures`, { name: "House", kind: "house" })).id as string;
  for (const [name, pitch, sqFt] of [
    ["A main", "6.00", "1500"],
    ["B front", "5.00", "1000"],
  ] as const) {
    const section = (await ok("POST", `/api/structures/${house}/sections`, { name, pitch, pitchLabel: "measured", pitchSource: "synthetic pitch gauge", stories: 1, layers: 1, system: "asphalt_shingle" })).id;
    await ok("POST", `/api/projects/${projectId}/measurements`, { kind: "roof_area", sectionId: section, value: sqFt, method: "sloped_area_on_roof", source: "synthetic tape" });
  }
  return projectId;
}

/** The version as GET reads it. */
const versionOf = async (id: string) => ok("GET", `/api/quote-versions/${id}`, undefined, 200);

/** Approves a version through the API; returns its document hash. */
async function approveVersion(id: string): Promise<string> {
  const v = await versionOf(id);
  const r = await ok("POST", `/api/quote-versions/${id}/approve`, { revision: v.version.revision, snapshotSha256: v.hashes.snapshotSha256 }, 200);
  return r.documentSha256 as string;
}

/** Prepares a cash version through the API on top of the current head; returns its id. */
async function prepareCash(projectId: string): Promise<string> {
  const page = await ok("GET", `/api/projects/${projectId}/quote`, undefined, 200);
  const head = (page.versions as { id: string }[]).at(-1)?.id ?? null;
  const made = await ok("POST", `/api/projects/${projectId}/quote-versions`, { idempotencyKey: randomUUID(), expectedHeadVersionId: head, pricing: { mode: "direct-rate", basis: "cash" } });
  return made.version.id as string;
}

const versionsOf = async (projectId: string) =>
  ((await ok("GET", `/api/projects/${projectId}/quote`, undefined, 200)).versions as { number: number; state: string; total: { known: boolean; value?: string } }[]).map(
    (v) => `${v.number}:${v.state}:${v.total.known ? v.total.value : "unknown"}`,
  );

test.beforeAll(async ({ baseURL: base }) => {
  baseURL = base!;
  stamp = Date.now();
  owner = { email: `quote-review-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E Quote Review Roofing", "--email", owner.email, "--name", "Quote Review Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  await anon.dispose();
  ownerApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(2) } });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
});

test.afterAll(async () => ownerApi?.dispose());

async function signedIn(browser: Browser, n: number, viewport = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ baseURL, viewport, deviceScaleFactor: 1, extraHTTPHeaders: client(n) });
  const res = await ctx.request.post("/api/auth/sign-in/email", { data: owner, headers: { origin: baseURL } });
  expect(res.ok(), `sign-in ${res.status()}`).toBe(true);
  const page = await ctx.newPage();
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  return { ctx, page };
}

const PREPARE = "**/api/projects/*/quote-versions";
const dialog = (page: Page, name: RegExp | string) => page.getByRole("dialog", { name });
const validUntil = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
const quote = (projectId: string) => `/projects/${projectId}/quote`;

/** Opens the prepare dialog and types a final price into it. */
async function typedPrepare(page: Page, n: number, price: string) {
  await page.getByRole("button", { name: `Prepare version ${n}…` }).click();
  const sheet = dialog(page, `Prepare version ${n}`);
  await sheet.getByRole("button", { name: "Typed final price" }).click();
  await sheet.getByLabel("Typed final price ($)").fill(price);
  return sheet;
}

test("F7: after Prepare gets no answer, an unchanged retry replays the version that request made", async ({ browser }) => {
  const projectId = await roof();
  const { ctx, page } = await signedIn(browser, 3);
  try {
    let calls = 0;
    // The first request reaches the server, which makes version 1; its answer never arrives.
    await page.route(PREPARE, async (route) => {
      calls += 1;
      if (calls === 1) {
        await route.fetch();
        await route.abort("connectionreset");
      } else await route.continue();
    });
    await page.goto(quote(projectId));
    const sheet = await typedPrepare(page, 1, "8100.00");
    await sheet.getByRole("button", { name: "Prepare version 1", exact: true }).click();
    await expect(sheet.getByRole("alert")).toBeVisible();
    expect(await versionsOf(projectId)).toEqual(["1:draft:8100.00"]);

    // The same request, the same key: the server replays the version it made, and no second one is made.
    await sheet.getByRole("button", { name: "Prepare version 1", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Quote, version 1" })).toBeVisible();
    await expect(page.locator("main")).toContainText("$8,100.00");
    expect(await versionsOf(projectId)).toEqual(["1:draft:8100.00"]);
    expect(calls).toBe(2);
  } finally {
    await ctx.close();
  }
});

test("F7: after Prepare gets no answer, an edited retry is refused by the server's own word and the next try prepares a new version", async ({ browser }) => {
  const projectId = await roof();
  const { ctx, page } = await signedIn(browser, 4);
  try {
    let calls = 0;
    await page.route(PREPARE, async (route) => {
      calls += 1;
      if (calls === 1) {
        await route.fetch();
        await route.abort("connectionreset");
      } else await route.continue();
    });
    await page.goto(quote(projectId));
    const sheet = await typedPrepare(page, 1, "8100.00");
    await sheet.getByRole("button", { name: "Prepare version 1", exact: true }).click();
    await expect(sheet.getByRole("alert")).toBeVisible();

    // The Owner corrects the price and tries again: version 1 already exists (with $8,100.00), so the server refuses the old head, and the page reads it again.
    await sheet.getByLabel("Typed final price ($)").fill("8150.00");
    await sheet.getByRole("button", { name: "Prepare version 1", exact: true }).click();
    // The 409 shows its alert and reads the page again, and that read renames the open sheet "Prepare version 2". The alert is looked for
    // on the renamed sheet: on "Prepare version 1" it was there only until the read came back, which a poll could miss.
    const next = dialog(page, "Prepare version 2");
    await expect(next.getByRole("alert")).toBeVisible();
    await expect(page.locator("main")).toContainText("Total $8,100.00");
    // The typed price is still there; the next try prepares version 2 with it.
    await expect(next.getByLabel("Typed final price ($)")).toHaveValue("8150.00");
    await next.getByRole("button", { name: "Prepare version 2", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Quote, version 2" })).toBeVisible();
    await expect(page.locator("main")).toContainText("$8,150.00");
    expect(await versionsOf(projectId)).toEqual(["1:draft:8100.00", "2:draft:8150.00"]);
  } finally {
    await ctx.close();
  }
});

test("F10: a 409 on Approve stays on screen when the page was opened without ?version", async ({ browser }) => {
  const projectId = await roof();
  const v1 = await prepareCash(projectId);
  const { ctx, page } = await signedIn(browser, 5);
  try {
    await page.goto(quote(projectId));
    await expect(page.getByRole("heading", { name: "Quote, version 1" })).toBeVisible();
    // Meanwhile version 2 is prepared elsewhere.
    await prepareCash(projectId);
    await page.getByRole("button", { name: "Approve version 1…" }).click();
    const ap = dialog(page, /Approve quote v1/);
    await ap.locator("#kit-f-until").fill(validUntil);
    const answer = page.waitForResponse((r) => r.url().endsWith(`/api/quote-versions/${v1}/approve`));
    await ap.getByRole("button", { name: "Approve", exact: true }).click();
    expect((await answer).status()).toBe(409);
    // The newer version is a warning with an Acknowledge, not a refusal (2026-12-16): nothing is approved until it is pressed.
    const warn = page.getByRole("dialog", { name: "Approve" });
    await expect(warn).toContainText("Version 1 has a newer version");
    await expect(warn.getByRole("button", { name: "Acknowledge" })).toBeVisible();
    await warn.getByRole("button", { name: "Cancel" }).click();
    // Version 1 stays shown, now marked superseded, and was not approved.
    await expect(page.getByRole("heading", { name: "Quote, version 1" })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`\\?version=${v1}$`));
    await expect(page.getByRole("button", { name: /^Version 1, Superseded/ })).toBeVisible();
    expect(await versionsOf(projectId)).toEqual(["1:draft:9250.00", "2:draft:9250.00"]);
  } finally {
    await ctx.close();
  }
});

test("F29: approving offline says that approval needs a connection and nothing was saved", async ({ browser }) => {
  const projectId = await roof();
  await prepareCash(projectId);
  const { ctx, page } = await signedIn(browser, 6);
  try {
    await page.goto(quote(projectId));
    await expect(page.getByRole("heading", { name: "Quote, version 1" })).toBeVisible();
    await ctx.setOffline(true);
    await expect(page.getByRole("button", { name: "Approve version 1…" })).toBeDisabled();
    await expect(page.locator("main")).toContainText("Approving needs a connection. Nothing was saved.");
    await ctx.setOffline(false);
    expect(await versionsOf(projectId)).toEqual(["1:draft:9250.00"]);
  } finally {
    await ctx.close();
  }
});

test("F31: a refused extra line is named as the sheet names it, not by its API path", async ({ browser }) => {
  const projectId = await roof();
  const { ctx, page } = await signedIn(browser, 7);
  try {
    await page.goto(quote(projectId));
    await page.getByRole("button", { name: "Prepare version 1…" }).click();
    const sheet = dialog(page, "Prepare version 1");
    await sheet.getByRole("button", { name: "Add an extra line" }).click();
    await sheet.getByLabel("Extra 1, description").fill("Chimney flashing");
    await sheet.getByRole("button", { name: "Prepare version 1", exact: true }).click();
    await expect(sheet.getByRole("alert")).toHaveText("Chimney flashing: Enter the amount.");
    // A decimal comma is refused on the phone, never read as 100 times the amount (F6).
    await sheet.getByLabel("Dollars").first().fill("2,75");
    await sheet.getByRole("button", { name: "Prepare version 1", exact: true }).click();
    await expect(sheet.getByRole("alert")).toHaveText("Chimney flashing: Use a point: 8,950.00");
    expect(await versionsOf(projectId)).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test("F10: a 409 on Return stays on screen, with the refusal on the dialog", async ({ browser }) => {
  const projectId = await roof();
  const v1 = await prepareCash(projectId);
  const { ctx, page } = await signedIn(browser, 8);
  try {
    await page.goto(quote(projectId));
    await expect(page.getByRole("heading", { name: "Quote, version 1" })).toBeVisible();
    // Meanwhile version 1 is approved elsewhere; this page still reads it as a draft.
    await approveVersion(v1);
    await page.getByRole("button", { name: /^Return to / }).click();
    const k6 = dialog(page, "Return version 1");
    await k6.getByRole("textbox").fill("Synthetic: re-measure the rear slope");
    await k6.getByRole("button", { name: "Return", exact: true }).click();
    await expect(k6).toContainText("Version 1 is approved; only a draft is returned to the estimator.");
    await expect(page.getByRole("heading", { name: "Quote, version 1" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByText(/^Approved by /).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /^Return to / })).toHaveCount(0);
    expect(await versionsOf(projectId)).toEqual(["1:approved:9250.00"]);
  } finally {
    await ctx.close();
  }
});

test("F40: the acceptance dialog sends the bound PDF hash and shows the server's answer", async ({ browser }) => {
  const projectId = await roof();
  const v1 = await prepareCash(projectId);
  const documentSha256 = await approveVersion(v1);
  const { ctx, page } = await signedIn(browser, 11);
  try {
    // CLK-10 is unset in the recorded constants, so the page asks for an Acknowledge. Here the page reads a price-hold
    // day, as it would with CLK-10 set; the server still warns, and its answer must reach the page.
    const held = (v: { id: string; validUntil: unknown; expired: unknown }) => {
      if (v.id !== v1) return v;
      return { ...v, validUntil: { known: true, value: "2099-12-31" }, expired: { known: true, value: false } };
    };
    await page.route((url) => url.pathname === `/api/quote-versions/${v1}`, async (route) => {
      // The new page aborts a read its effect replaces (an abort controller), and the route is then already handled: not a failure.
      try {
        const res = await route.fetch();
        const body = await res.json();
        await route.fulfill({ response: res, json: { ...body, version: held(body.version) } });
      } catch {
        /* aborted by the page */
      }
    });
    await page.route((url) => url.pathname === `/api/projects/${projectId}/quote`, async (route) => {
      try {
        const res = await route.fetch();
        const body = await res.json();
        await route.fulfill({ response: res, json: { ...body, versions: body.versions.map(held) } });
      } catch {
        /* aborted by the page */
      }
    });
    const sent: Record<string, unknown>[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST" && r.url().endsWith(`/api/quote-versions/${v1}/accept`)) sent.push(r.postDataJSON());
    });
    await page.goto(quote(projectId));
    const open = page.getByRole("button", { name: "Record acceptance…" });
    await expect(open).toBeEnabled();
    await open.click();
    const accept = dialog(page, /Record acceptance of version 1/);
    const button = accept.getByRole("button", { name: "Record acceptance", exact: true });
    // No way chosen: nothing is sent.
    await button.click();
    await expect(accept.getByRole("alert")).toBeVisible();
    expect(sent).toEqual([]);
    await accept.getByRole("button", { name: "Signed paper" }).click();
    await accept.getByLabel("Note (optional)").fill("Synthetic: the signed paper was handed over.");
    const answer = page.waitForResponse((r) => r.url().endsWith(`/api/quote-versions/${v1}/accept`));
    await button.click();
    expect((await answer).status()).toBe(409);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ documentSha256, method: "signed_paper", note: "Synthetic: the signed paper was handed over.", revision: 2 });
    expect(String(sent[0]!.idempotencyKey).length).toBeGreaterThanOrEqual(8);
    // The server holds no valid-until date (CLK-10 unset), so it warns instead of refusing (2026-12-16): the page shows the warning with its Acknowledge.
    const ack = dialog(page, "Record acceptance");
    await expect(ack).toContainText("CLK-10");
    expect(await versionsOf(projectId)).toEqual(["1:approved:9250.00"]);
    const again = page.waitForResponse((r) => r.url().endsWith(`/api/quote-versions/${v1}/accept`));
    await ack.getByRole("button", { name: "Acknowledge" }).click();
    expect((await again).status()).toBe(200);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toMatchObject({ documentSha256, method: "signed_paper", revision: 2, idempotencyKey: sent[0]!.idempotencyKey });
    expect(sent[1]!.acknowledge).toHaveLength(1);
    expect(await versionsOf(projectId)).toEqual(["1:accepted:9250.00"]);
    // The 409 reloads the page through the rewritten routes, and the new page aborts a read its effect replaces, which leaves a handler with a request that is gone:
    // stop the handlers and ignore what they throw (old: behavior "wait", which waited for a handler that could not finish).
    await page.unrouteAll({ behavior: "ignoreErrors" });
  } finally {
    await ctx.close();
  }
});
