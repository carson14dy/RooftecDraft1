import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { type APIRequestContext, type Browser, expect, request as apiRequest, test } from "@playwright/test";

// T12 review regressions on the Quote screen: after Prepare got no answer, an unchanged retry replays the version
// that request made and an edited retry is not stuck on "key already used" (F7); a 409 on Approve stays on screen
// when the page was opened without ?version (F10); approving offline says nothing was approved (F29); a 400 names
// the form's own field (F31); on a phone the Owner's actions come before the preview (F30); and the acceptance form
// sends the bound hash and shows the server's answer (F40).
// Synthetic roofs and people only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ mode: "serial", timeout: 120_000 });

const RUN = 1 + Math.floor(Math.random() * 250);
const client = (n: number) => ({ "x-forwarded-for": `10.94.${n}.${RUN}` });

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
    await page.goto(`/projects/${projectId}/quote`);
    const form = page.getByRole("form", { name: "Prepare a version" });
    await form.locator('[data-mode="final-entered"]').click();
    await form.getByLabel("Typed final price, dollars").fill("8100.00");
    await form.getByRole("button", { name: "Prepare version 1" }).click();
    await expect(form.getByRole("alert")).toHaveText(
      "No answer from the server, so version 1 may already be prepared. Press Prepare again without changing anything: the same request never makes a second version.",
    );
    expect(await versionsOf(projectId)).toEqual(["1:draft:8100.00"]);

    await form.getByRole("button", { name: "Prepare version 1" }).click();
    await expect(page.getByTestId("version-detail")).toHaveAttribute("data-version", "1");
    await expect(page.getByTestId("detail-total")).toHaveText("$8,100.00");
    expect(await versionsOf(projectId)).toEqual(["1:draft:8100.00"]);
    expect(calls).toBe(2);
  } finally {
    await ctx.close();
  }
});

test("F7: after Prepare gets no answer, an edited retry says what happened and the next try prepares a new version", async ({ browser }) => {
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
    await page.goto(`/projects/${projectId}/quote`);
    const form = page.getByRole("form", { name: "Prepare a version" });
    await form.locator('[data-mode="final-entered"]').click();
    await form.getByLabel("Typed final price, dollars").fill("8100.00");
    await form.getByRole("button", { name: "Prepare version 1" }).click();
    await expect(form.getByRole("alert")).toContainText("No answer from the server");

    // The Owner corrects the price and tries again: that key already made version 1, with $8,100.00.
    await form.getByLabel("Typed final price, dollars").fill("8150.00");
    await form.getByRole("button", { name: "Prepare version 1" }).click();
    await expect(form.getByRole("alert")).toHaveText(
      "Your earlier try was saved as a version with other choices than these; the list now shows it. Prepare again to make a new version.",
    );
    await expect(page.getByTestId("versions-table").locator('tr[data-version="1"]')).toContainText("$8,100.00");
    // The typed price is still there, and the next try makes version 2 with it.
    await expect(form.getByLabel("Typed final price, dollars")).toHaveValue("8150.00");
    await form.getByRole("button", { name: "Prepare version 2" }).click();
    await expect(page.getByTestId("version-detail")).toHaveAttribute("data-version", "2");
    await expect(page.getByTestId("detail-total")).toHaveText("$8,150.00");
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
    await page.goto(`/projects/${projectId}/quote`);
    await expect(page.getByTestId("version-detail")).toHaveAttribute("data-version", "1");
    // Meanwhile version 2 is prepared elsewhere.
    await prepareCash(projectId);
    const answer = page.waitForResponse((r) => r.url().endsWith(`/api/quote-versions/${v1}/approve`));
    await page.getByRole("button", { name: "Approve version 1" }).click();
    expect((await answer).status()).toBe(409);
    await expect(page.getByTestId("action-refused")).toHaveText("Version 1 has a newer version; approve the latest one.");
    // Version 1 stays shown, now marked superseded, and was not approved.
    await expect(page.getByTestId("version-detail")).toHaveAttribute("data-version", "1");
    await expect(page).toHaveURL(new RegExp(`\\?version=${v1}$`));
    await expect(page.getByTestId("superseded-note")).toBeVisible();
    expect(await versionsOf(projectId)).toEqual(["1:draft:9250.00", "2:draft:9250.00"]);
  } finally {
    await ctx.close();
  }
});

test("F29: approving offline says that approval needs a connection and nothing was approved", async ({ browser }) => {
  const projectId = await roof();
  await prepareCash(projectId);
  const { ctx, page } = await signedIn(browser, 6);
  try {
    await page.goto(`/projects/${projectId}/quote`);
    await expect(page.getByTestId("version-detail")).toHaveAttribute("data-version", "1");
    await ctx.setOffline(true);
    await page.getByRole("button", { name: "Approve version 1" }).click();
    await expect(page.getByRole("form", { name: "Approve version 1" }).getByRole("alert")).toHaveText("Approval needs a connection; nothing was approved.");
    await ctx.setOffline(false);
    expect(await versionsOf(projectId)).toEqual(["1:draft:9250.00"]);
  } finally {
    await ctx.close();
  }
});

test("F31: a refused extra line is named as the form names it, not by its API path", async ({ browser }) => {
  const projectId = await roof();
  const { ctx, page } = await signedIn(browser, 7);
  try {
    await page.goto(`/projects/${projectId}/quote`);
    const form = page.getByRole("form", { name: "Prepare a version" });
    await form.getByRole("button", { name: "+ Add an extra line" }).click();
    await form.getByLabel("Extra line 1, description").fill("Chimney flashing");
    await form.getByRole("button", { name: "Prepare version 1" }).click();
    await expect(form.getByRole("alert")).toHaveText("The amount on extra line 1 is dollars with at most 2 decimals; it is never rounded.");
    // A decimal comma is refused on the phone, never read as 100 times the amount (F6).
    await form.getByLabel("Extra line 1, dollars").fill("2,75");
    await form.getByRole("button", { name: "Prepare version 1" }).click();
    await expect(form.getByRole("alert")).toHaveText('Extra line 1, dollars: "2,75" has a comma that is not a thousands separator. Use a period for cents, for example 12,500.00.');
    expect(await versionsOf(projectId)).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test("F10: a 409 on Return stays on screen after the reload takes the Return form away", async ({ browser }) => {
  const projectId = await roof();
  const v1 = await prepareCash(projectId);
  const { ctx, page } = await signedIn(browser, 8);
  try {
    await page.goto(`/projects/${projectId}/quote`);
    await expect(page.getByTestId("version-detail")).toHaveAttribute("data-version", "1");
    // Meanwhile version 1 is approved elsewhere; this page still reads it as a draft.
    await approveVersion(v1);
    await page.getByText("Return to the estimator").click();
    await page.getByRole("form", { name: "Return version 1 to the estimator" }).getByLabel("Why").fill("Synthetic: re-measure the rear slope");
    await page.getByRole("button", { name: "Return version 1" }).click();
    await expect(page.getByTestId("action-refused")).toHaveText("Version 1 is approved; only a draft is returned to the estimator.");
    await expect(page.getByTestId("version-detail").locator('.state-pill[data-state="approved"]')).toBeVisible();
    await expect(page.getByText("Return to the estimator")).toHaveCount(0);
    expect(await versionsOf(projectId)).toEqual(["1:approved:9250.00"]);
  } finally {
    await ctx.close();
  }
});

test("F30: on a phone the Owner's actions come before the preview; on a wide screen they head the right-hand rail", async ({ browser }) => {
  const projectId = await roof();
  await prepareCash(projectId);
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1440, height: 900 },
  ]) {
    const { ctx, page } = await signedIn(browser, viewport.width === 390 ? 9 : 10, viewport);
    try {
      await page.goto(`/projects/${projectId}/quote`);
      const actions = (await page.getByTestId("version-actions").boundingBox())!;
      const preview = (await page.getByTestId("doc-preview").boundingBox())!;
      const record = (await page.getByRole("complementary", { name: "Version 1: internal figures and record" }).boundingBox())!;
      if (viewport.width === 390) {
        expect(actions.y, "the actions sit above the customer preview").toBeLessThan(preview.y);
        expect(actions.y, "the actions start within the first two screens").toBeLessThan(2 * viewport.height);
        expect(record.y, "the internal figures and record follow the preview").toBeGreaterThan(preview.y);
      } else {
        expect(actions.x, "the actions are in the right-hand rail").toBeGreaterThan(preview.x + preview.width);
        expect(record.x).toBe(actions.x);
        expect(record.y, "the internal figures and record sit under the actions").toBeGreaterThan(actions.y + actions.height);
        expect(record.y - (actions.y + actions.height), "no gap opens between them").toBeLessThan(40);
      }
    } finally {
      await ctx.close();
    }
  }
});

test("F40: the acceptance form sends the bound PDF hash and shows the server's answer", async ({ browser }) => {
  const projectId = await roof();
  const v1 = await prepareCash(projectId);
  const documentSha256 = await approveVersion(v1);
  const { ctx, page } = await signedIn(browser, 11);
  try {
    // CLK-10 is unset in the recorded constants, so the screen holds acceptance. Here the screen reads a price-hold
    // day, as it would with CLK-10 set; the server still holds the version, and its answer must reach the screen.
    const held = (v: { id: string; validUntil: unknown; expired: unknown }) => {
      if (v.id !== v1) return v;
      return { ...v, validUntil: { known: true, value: "2099-12-31" }, expired: { known: true, value: false } };
    };
    await page.route((url) => url.pathname === `/api/quote-versions/${v1}`, async (route) => {
      const res = await route.fetch();
      const body = await res.json();
      await route.fulfill({ response: res, json: { ...body, version: held(body.version) } });
    });
    await page.route((url) => url.pathname === `/api/projects/${projectId}/quote`, async (route) => {
      const res = await route.fetch();
      const body = await res.json();
      await route.fulfill({ response: res, json: { ...body, versions: body.versions.map(held) } });
    });
    const sent: Record<string, unknown>[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST" && r.url().endsWith(`/api/quote-versions/${v1}/accept`)) sent.push(r.postDataJSON());
    });
    await page.goto(`/projects/${projectId}/quote`);
    const form = page.getByTestId("accept-form");
    await expect(form.getByTestId("bound-hash")).toHaveText(`PDF SHA-256 ${documentSha256}`);
    await expect(page.getByTestId("accept-blocked")).toHaveCount(0);
    const button = form.getByRole("button", { name: "Record acceptance" });
    await expect(button).not.toHaveAttribute("aria-disabled", "true");
    // The note is required: nothing is sent without it.
    await button.click();
    await expect.poll(() => form.getByLabel("Note").evaluate((el) => (el as HTMLTextAreaElement).validity.valueMissing)).toBe(true);
    expect(sent).toEqual([]);
    await form.getByLabel("Evidence").selectOption("signed_pdf_returned");
    await form.getByLabel("Note").fill("Synthetic: the signed PDF came back by email.");
    const answer = page.waitForResponse((r) => r.url().endsWith(`/api/quote-versions/${v1}/accept`));
    await button.click();
    expect((await answer).status()).toBe(409);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ documentSha256, method: "signed_pdf_returned", note: "Synthetic: the signed PDF came back by email.", revision: 2 });
    expect(String(sent[0]!.idempotencyKey).length).toBeGreaterThanOrEqual(8);
    await expect(page.getByTestId("action-refused")).toHaveText("Price-hold days are unset (CLK-10), so no version can be accepted yet.");
    expect(await versionsOf(projectId)).toEqual(["1:approved:9250.00"]);
    // The 409 reloads the page through the rewritten routes; let that finish before the context closes.
    await page.unrouteAll({ behavior: "wait" });
  } finally {
    await ctx.close();
  }
});
