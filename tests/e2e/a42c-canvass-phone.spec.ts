import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { expect, type APIRequestContext, type Browser, type Page, request as apiRequest, test } from "@playwright/test";
import pg from "pg";

import { clientFor } from "./addresses";

// A42c T4: the live canvass phone at /canvass/phone, at phone size. A Sales member with a licence walks doors in street order and Next door skips a struck
// (Do not knock) door. With no signal a result is saved in the phone's own IndexedDB (rooftec-canvass), shown as "On this phone", still there after a reload
// with no signal (the page opens from the service worker's cache), and sent exactly once when the signal returns. A member with no licence has the result
// held with its reason and not counted. A queued Do not knock strikes the door at once and takes no second result. Sign out empties the stored doors. The
// General contractor and Crew are not offered the page and store nothing. What the phone keeps is the allow-list and no owner field.
// Synthetic data only (invented buildings, in a corner of their own). Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ mode: "serial", timeout: 120_000 });

const RUN = 1 + Math.floor(Math.random() * 250);
const client = clientFor("a42c-canvass-phone");
const stamp = Date.now();
const password = `E2e-${randomUUID().slice(0, 8)}-pass`;
const PHONE = { width: 390, height: 800 };
/** The invented street: its own corner of the map. Doors run east along one latitude, so street order is west to east. */
const AT = { lng: -96.8 + (RUN % 50) / 1000, lat: 43.72 };
const NO_CONTACT_ACTIONS = /(?:tel|sms|mailto):/i;

type Who = "owner" | "sales" | "sales2" | "nolic" | "gc" | "crew";
const emails: Record<Who, string> = Object.fromEntries((["owner", "sales", "sales2", "nolic", "gc", "crew"] as const).map((k) => [k, `a42c-${k}-${stamp}@rooftec.test`])) as Record<Who, string>;
const memberIds: Partial<Record<Who, string>> = {};
let db: pg.Pool;
let ownerApi: APIRequestContext;
const ids = { d1: "", d2: "", dnk: "", d4: "", n1: "", n2: "", s1: "", s2: "", s3: "" };
const short = (id: string) => id.slice(0, 8);

async function building(lat: number, lng: number): Promise<string> {
  return (
    await db.query<{ id: string }>(
      `insert into building_index (region_key, source, source_id, occupancy, primary_use, sq_feet, validation, location, footprint, release, seen_at)
       values ('us-sd-sioux-falls', 'usa_structures', $1, 'Residential', 'Single Family Dwelling', 1500, 'Manual', st_setsrid(st_makepoint($3, $2), 4326),
               st_multi(st_makeenvelope($3 - 0.00008, $2 - 0.00006, $3 + 0.00008, $2 + 0.00006, 4326)), 'synthetic e2e a42c', now()) returning id`,
      [randomUUID(), lat, lng],
    )
  ).rows[0]!.id;
}

test.beforeAll(async ({ baseURL }) => {
  db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E A42c Roofing", "--email", emails.owner, "--name", "A42c Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: password } })).ok()).toBe(true);
  ownerApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(2) } });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: { email: emails.owner, password } })).ok()).toBe(true);
  for (const [key, role] of [["sales", "estimator"], ["sales2", "estimator"], ["nolic", "estimator"], ["gc", "general_contractor"], ["crew", "crew"]] as const) {
    const invite = await ownerApi.post("/api/members", { data: { email: emails[key], name: `A42c ${key}`, role } });
    expect(invite.status(), await invite.text()).toBe(201);
    const body = (await invite.json()) as { setPasswordToken: string; member: { id: string } };
    memberIds[key] = body.member.id;
    expect((await anon.post("/api/auth/reset-password", { data: { token: body.setPasswordToken, newPassword: password } })).ok()).toBe(true);
  }
  await anon.dispose();

  // Four doors for Sales on one street, west to east; the third is Do not knock (marked by Sales below, the way the server keeps it). Two for the member with no licence.
  ids.d1 = await building(AT.lat, AT.lng);
  ids.d2 = await building(AT.lat, AT.lng + 0.0003);
  ids.dnk = await building(AT.lat, AT.lng + 0.0006);
  ids.d4 = await building(AT.lat, AT.lng + 0.0009);
  ids.n1 = await building(AT.lat + 0.001, AT.lng);
  ids.n2 = await building(AT.lat + 0.001, AT.lng + 0.0003);
  // Three doors for a second licensed Sales member (a phone shared by two people, or one person signing in again).
  ids.s1 = await building(AT.lat + 0.002, AT.lng);
  ids.s2 = await building(AT.lat + 0.002, AT.lng + 0.0003);
  ids.s3 = await building(AT.lat + 0.002, AT.lng + 0.0006);
  const assign = async (b: string, who: Who) =>
    expect((await ownerApi.post(`/api/canvass/buildings/${b}/events`, { data: { idempotencyKey: randomUUID(), kind: "assign", assignedTo: memberIds[who] } })).status()).toBe(201);
  for (const b of [ids.d1, ids.d2, ids.dnk, ids.d4]) await assign(b, "sales");
  for (const b of [ids.n1, ids.n2]) await assign(b, "nolic");
  for (const b of [ids.s1, ids.s2, ids.s3]) await assign(b, "sales2");
  for (const [who, tag] of [["sales", "A42C"], ["sales2", "A42D"]] as const) {
    const lic = await ownerApi.post("/api/canvass/licences", { data: { membershipId: memberIds[who], licenceNumber: `PL-${tag}-${RUN}`, expiresOn: null } });
    expect(lic.status()).toBe(201);
  }
  // Sales marks the third door Do not knock through the API with their own session.
  const sales = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(3) } });
  expect((await sales.post("/api/auth/sign-in/email", { data: { email: emails.sales, password } })).ok()).toBe(true);
  const marked = await sales.post(`/api/canvass/buildings/${ids.dnk}/events`, { data: { idempotencyKey: randomUUID(), kind: "status", status: "do_not_knock", dnkReason: "sign_posted" } });
  expect(marked.status(), await marked.text()).toBe(201);
  await sales.dispose();
});

test.afterAll(async () => {
  await ownerApi?.dispose();
  await db?.end();
});

/** A signed-in phone-sized page on the given member. */
async function open(browser: Browser, baseURL: string | undefined, who: Who, n: number) {
  const ctx = await browser.newContext({ baseURL, viewport: PHONE, extraHTTPHeaders: client(n) });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(emails[who]);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/sign-in"));
  return { ctx, page, errors };
}

/** Signs a member in on a page of the context (the form, as a person would). */
async function signInOn(page: Page, who: Who) {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(emails[who]);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/sign-in"));
}

/** The phone's calls to the server fail while the browser still says it is online (a weak signal): doors are read from the phone's own store. */
const noSignal = (page: Page) => page.route(/\/api\/canvass\/(phone|buildings)/, (route) => route.abort("connectionfailed"));

/** Everything in one store of the phone's own database, or null when the database or the store does not exist (it is never created here). */
async function readStore(page: Page, store: "doors" | "outbox" | "held"): Promise<unknown[] | null> {
  return page.evaluate(async (name) => {
    const dbs = await indexedDB.databases();
    if (!dbs.some((d) => d.name === "rooftec-canvass")) return null;
    const handle = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("rooftec-canvass");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    try {
      if (!handle.objectStoreNames.contains(name)) return null;
      return await new Promise<unknown[]>((resolve, reject) => {
        const req = handle.transaction(name).objectStore(name).getAll();
        req.onsuccess = () => resolve(req.result as unknown[]);
        req.onerror = () => reject(req.error);
      });
    } finally {
      handle.close();
    }
  }, store);
}

const row = (page: Page, id: string) => page.locator(".pg-row").filter({ hasText: short(id) });
const doorSheet = (page: Page) => page.locator('[data-s="door"]');
const tile = (page: Page, name: string) => page.getByRole("group", { name: "Door result" }).getByRole("button", { name, exact: true });

/** The page has drawn its doors and the service worker holds the page for a start with no signal. */
async function ready(page: Page, firstDoor: string) {
  await expect(row(page, firstDoor)).toBeVisible({ timeout: 20_000 });
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await expect.poll(() => page.evaluate(async () => (await caches.has("canvass-phone-shell-v1")) && (await (await caches.open("canvass-phone-shell-v1")).keys()).length > 0), { timeout: 20_000 }).toBe(true);
}

const actorOf = async (email: string) => (await db.query<{ id: string }>("select id from auth_user where email = $1", [email])).rows[0]!.id;
const eventsOf = async (building: string) =>
  (await db.query<{ status: string; idempotency_key: string }>("select status, idempotency_key from canvass_event where building_id = $1 and kind = 'status' order by seq", [building])).rows;

test("Sales with a licence: doors in street order, and Next door skips a Do-not-knock door", async ({ browser, baseURL }) => {
  const { ctx, page, errors } = await open(browser, baseURL, "sales", 10);
  try {
    await page.goto("/canvass/phone");
    await ready(page, ids.d1);
    await expect(page.locator(".pg-count")).toContainText("4 doors");
    const order = await page.locator(".pg-row").evaluateAll((els) => els.map((e) => e.textContent ?? ""));
    expect(order.map((t) => [ids.d1, ids.d2, ids.dnk, ids.d4].findIndex((id) => t.includes(short(id))))).toEqual([0, 1, 2, 3]);
    await expect(page.getByText("License on file").first()).toBeVisible();
    // The Do-not-knock door is struck.
    await expect(row(page, ids.dnk)).toHaveClass(/is-dnk/);
    await expect(row(page, ids.dnk)).toContainText("Do not knock");
    // The walk opens on the first open door; Next door from the second skips the struck third and lands on the fourth.
    await expect(doorSheet(page)).toContainText(short(ids.d1));
    await row(page, ids.d2).click();
    await expect(doorSheet(page)).toContainText(short(ids.d2));
    await page.getByRole("button", { name: "Next door", exact: true }).click();
    await expect(doorSheet(page)).toContainText(short(ids.d4));
    await expect(doorSheet(page)).toContainText("door 4 of 4");
    await page.getByRole("button", { name: "Previous door", exact: true }).click();
    await expect(doorSheet(page)).toBeVisible();
    // The stored doors hold the allow-list and no owner field.
    const stored = (await readStore(page, "doors")) as Array<Record<string, unknown>>;
    expect(stored).toHaveLength(1);
    const snap = stored[0]! as { me: object; licence: object; dnk: object; doors: Array<object> };
    expect(Object.keys(snap).sort()).toEqual(["asOf", "dnk", "doors", "licence", "me"]);
    expect(Object.keys(snap.me).sort()).toEqual(["membershipId", "name", "role", "timeZone"]);
    expect(Object.keys(snap.licence).sort()).toEqual(["expiresOn", "onFile"]);
    expect(Object.keys(snap.dnk).sort()).toEqual(["ids", "points"]);
    expect(snap.doors).toHaveLength(4);
    for (const d of snap.doors) expect(Object.keys(d).sort()).toEqual(["address", "dnk", "id", "lat", "lng", "status"]);
    expect(JSON.stringify(snap)).not.toMatch(/owner|mailing|contractor|phone"|email/i);
    expect(await page.content()).not.toMatch(NO_CONTACT_ACTIONS);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test("offline: a door result is queued, survives a reload with no signal, and is sent once when the signal returns", async ({ browser, baseURL }) => {
  const { ctx, page, errors } = await open(browser, baseURL, "sales", 11);
  try {
    await page.goto("/canvass/phone");
    await ready(page, ids.d1);
    await expect(doorSheet(page)).toContainText(short(ids.d1));
    await ctx.setOffline(true);
    await tile(page, "No answer").click();
    await expect(row(page, ids.d1)).toContainText("On this phone");
    await expect(row(page, ids.d1)).toContainText("No answer");
    const queued = (await readStore(page, "outbox")) as Array<{ id: string; buildingId: string; status: string }>;
    expect(queued.map((q) => [q.buildingId, q.status])).toEqual([[ids.d1, "no_answer"]]);
    const key = queued[0]!.id;
    expect(await eventsOf(ids.d1)).toEqual([]);

    // No signal, page reloaded: it opens from the service worker's cache and the result is still queued.
    await page.reload();
    await expect(row(page, ids.d1)).toBeVisible({ timeout: 20_000 });
    await expect(row(page, ids.d1)).toContainText("On this phone");
    expect(((await readStore(page, "outbox")) as Array<{ id: string }>).map((q) => q.id)).toEqual([key]);
    // The list's age line reads from the stored asOf, not "unknown".
    await page.getByRole("button", { name: "Offline" }).click();
    const age = page.locator("#pg-ban");
    await expect(age).toContainText(/Do-not-knock list last updated \d{1,2}:\d{2} [ap]m\./);
    await expect(age).not.toContainText("unknown");

    // The signal returns: sent once, the queue empties.
    await ctx.setOffline(false);
    await expect.poll(async () => (await eventsOf(ids.d1)).length, { timeout: 30_000 }).toBe(1);
    expect((await eventsOf(ids.d1))[0]).toEqual({ status: "no_answer", idempotency_key: key });
    await expect.poll(async () => ((await readStore(page, "outbox")) ?? []).length, { timeout: 30_000 }).toBe(0);
    await expect(row(page, ids.d1)).not.toContainText("On this phone");
    // Nothing sends it a second time.
    await page.reload();
    await expect(row(page, ids.d1)).toContainText("No answer");
    await page.waitForTimeout(1500);
    expect((await db.query("select 1 from canvass_event where idempotency_key = $1", [key])).rowCount).toBe(1);
    expect(await readStore(page, "held")).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test("a member with no licence: the result is held with its reason and not counted", async ({ browser, baseURL }) => {
  const { ctx, page, errors } = await open(browser, baseURL, "nolic", 12);
  try {
    await page.goto("/canvass/phone");
    await ready(page, ids.n1);
    await expect(page.getByText("No peddler license on file").first()).toBeVisible();
    await ctx.setOffline(true);
    await tile(page, "Interested").click();
    await expect(row(page, ids.n1)).toContainText("On this phone");
    await expect(page.locator(".pg-count")).toContainText("1 interested");
    await ctx.setOffline(false);
    await expect.poll(async () => ((await readStore(page, "held")) ?? []).length, { timeout: 30_000 }).toBe(1);
    expect(((await readStore(page, "outbox")) ?? []).length).toBe(0);
    // Shown with its reason words; the door keeps no status and the count has no Interested in it.
    await row(page, ids.n1).click();
    await expect(doorSheet(page)).toContainText("Held: no peddler license on file when it arrived. Interested was not counted.");
    await expect(row(page, ids.n1)).toContainText("Held");
    await expect(row(page, ids.n1)).toContainText("Not visited");
    await expect(page.locator(".pg-count")).toContainText("0 interested");
    expect(await eventsOf(ids.n1)).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test("a queued Do not knock strikes the door at once and takes no second result", async ({ browser, baseURL }) => {
  const { ctx, page, errors } = await open(browser, baseURL, "sales", 13);
  try {
    await page.goto("/canvass/phone");
    await ready(page, ids.d2);
    await ctx.setOffline(true);
    await row(page, ids.d2).click();
    await expect(doorSheet(page)).toContainText(short(ids.d2));
    await page.locator("#kit-dnk-b").click();
    const sheet = page.locator('[data-sh-pop="P-100"]');
    await sheet.getByRole("button", { name: "Mark do not knock", exact: true }).click();
    // No reason picked: it warns (Gates 3: nothing is blocked), nothing is queued yet and the sheet stays.
    await expect(sheet).toContainText("Do not knock is recorded with a reason (Sign posted, or Asked not to return) and none was chosen. It will show as reason not recorded. Press Mark do not knock again to Acknowledge.");
    expect(((await readStore(page, "outbox")) ?? []).length).toBe(0);
    await sheet.getByRole("button", { name: "Sign posted", exact: true }).click();
    await sheet.getByRole("button", { name: "Mark do not knock", exact: true }).click();
    await expect(sheet).toHaveCount(0);
    await expect(row(page, ids.d2)).toHaveClass(/is-dnk/);
    await expect(row(page, ids.d2)).toContainText("On this phone");
    // The door is locked: no result tile is offered for a second result, and the phone's queue holds the one item.
    await row(page, ids.d2).click();
    await expect(doorSheet(page)).toContainText(short(ids.d2));
    await expect(page.getByRole("group", { name: "Door result" })).toHaveCount(0);
    await expect(doorSheet(page)).toContainText("Reason: Sign posted.");
    const queued = (await readStore(page, "outbox")) as Array<{ buildingId: string; status: string }>;
    expect(queued.filter((q) => q.buildingId === ids.d2).map((q) => q.status)).toEqual(["do_not_knock"]);
    // Next door from the first door passes the struck door.
    await row(page, ids.d1).click();
    await page.getByRole("button", { name: "Next door", exact: true }).click();
    await expect(doorSheet(page)).toContainText(short(ids.d4));
    // Back online it is sent once, with its reason.
    await ctx.setOffline(false);
    await expect.poll(async () => (await eventsOf(ids.d2)).map((e) => e.status), { timeout: 30_000 }).toEqual(["do_not_knock"]);
    await expect.poll(async () => ((await readStore(page, "outbox")) ?? []).length, { timeout: 30_000 }).toBe(0);
    expect((await db.query<{ dnk_reason: string }>("select dnk_reason from canvass_event where building_id = $1 and kind = 'status'", [ids.d2])).rows[0]!.dnk_reason).toBe("sign_posted");
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test("sign out clears the stored doors", async ({ browser, baseURL }) => {
  const { ctx, page } = await open(browser, baseURL, "sales", 14);
  try {
    await page.goto("/canvass/phone");
    await ready(page, ids.d1);
    expect(((await readStore(page, "doors")) ?? []).length).toBe(1);
    await page.locator("#pg-me-b").click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await page.waitForURL(/\/sign-in/);
    expect(await readStore(page, "doors")).toEqual([]);
  } finally {
    await ctx.close();
  }
});

for (const [who, n] of [["gc", 15], ["crew", 16]] as const) {
  test(`the ${who === "gc" ? "General contractor" : "Crew"} is not offered the canvass phone and nothing is stored`, async ({ browser, baseURL }) => {
    const { ctx, page } = await open(browser, baseURL, who, n);
    try {
      await page.goto("/");
      expect(await page.locator('a[href="/canvass/phone"]').count()).toBe(0);
      await page.goto("/canvass/phone");
      await page.waitForLoadState("networkidle");
      if (new URL(page.url()).pathname === "/canvass/phone") {
        await expect(page.getByText("This page is for canvassers")).toBeVisible();
        await expect(page.locator(".pg-row")).toHaveCount(0);
      }
      const doors = await readStore(page, "doors");
      expect(doors === null || doors.length === 0).toBe(true);
      const outbox = await readStore(page, "outbox");
      expect(outbox === null || outbox.length === 0).toBe(true);
    } finally {
      await ctx.close();
    }
  });
}

test("a queue saved for one member is never sent under another member's session, and the next member's own results are sent", async ({ browser, baseURL }) => {
  // The phone is shared: A's session ends with no sign-out, B signs in, and the page asks the server who is signed in before it sends anything.
  const { ctx, page, errors } = await open(browser, baseURL, "sales", 17);
  try {
    await page.goto("/canvass/phone");
    await ready(page, ids.d4);
    await noSignal(page);
    await row(page, ids.d4).click();
    await expect(doorSheet(page)).toContainText(short(ids.d4));
    await tile(page, "Not interested").click();
    await expect(row(page, ids.d4)).toContainText("On this phone");
    const queued = (await readStore(page, "outbox")) as Array<{ id: string; membershipId: string; buildingId: string }>;
    expect(queued.map((q) => q.buildingId)).toEqual([ids.d4]);
    expect(queued[0]!.membershipId).toBe(memberIds.sales);
    const key = queued[0]!.id;

    // A's session ends (cookies gone, no sign-out: A's doors stay in the phone's store), and B signs in on another tab.
    await ctx.clearCookies();
    const tab = await ctx.newPage();
    await signInOn(tab, "sales2");
    await tab.close();

    // The signal is back for A's page: the server answers B's doors, and A's queue is not sent.
    await page.unroute(/\/api\/canvass\/(phone|buildings)/);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(row(page, ids.s1)).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(2500);
    expect((await db.query("select 1 from canvass_event where idempotency_key = $1", [key])).rowCount).toBe(0);
    expect((await readStore(page, "outbox") as Array<{ id: string }>).map((q) => q.id)).toEqual([key]);
    expect(await readStore(page, "held")).toEqual([]);
    await expect(row(page, ids.d4)).toHaveCount(0);

    // B's own result is sent, recorded as B, and A's item still waits for A.
    await row(page, ids.s1).click();
    await expect(doorSheet(page)).toContainText(short(ids.s1));
    await tile(page, "No answer").click();
    await expect.poll(async () => (await eventsOf(ids.s1)).map((e) => e.status), { timeout: 30_000 }).toEqual(["no_answer"]);
    const b = await db.query<{ actor: string }>("select actor from canvass_event where building_id = $1 and kind = 'status'", [ids.s1]);
    expect(b.rows[0]!.actor).toBe(await actorOf(emails.sales2));
    expect((await readStore(page, "outbox") as Array<{ id: string }>).map((q) => q.id)).toEqual([key]);
    expect((await db.query("select 1 from canvass_event where idempotency_key = $1", [key])).rowCount).toBe(0);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test("after a sign-out and a new sign-in the member's queue is sent at the page's start", async ({ browser, baseURL }) => {
  // The doors store is empty after a sign-out, so the start must learn who is signed in from the server before it sends.
  const { ctx, page, errors } = await open(browser, baseURL, "sales2", 18);
  try {
    await page.goto("/canvass/phone");
    await ready(page, ids.s2);
    await noSignal(page);
    await row(page, ids.s2).click();
    await expect(doorSheet(page)).toContainText(short(ids.s2));
    await tile(page, "No answer").click();
    await expect(row(page, ids.s2)).toContainText("On this phone");
    const key = ((await readStore(page, "outbox")) as Array<{ id: string }>)[0]!.id;
    await page.unroute(/\/api\/canvass\/(phone|buildings)/);
    expect(await eventsOf(ids.s2)).toEqual([]);
    // Sign out (the doors go, the queue stays), then sign in again: the page starts with no stored doors and sends.
    await page.locator("#pg-me-b").click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await page.waitForURL(/\/sign-in/);
    expect(await readStore(page, "doors")).toEqual([]);
    expect(((await readStore(page, "outbox")) as Array<{ id: string }>).map((q) => q.id)).toEqual([key]);
    await page.getByLabel("Email").fill(emails.sales2);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(/\/canvass\/phone/);
    await expect.poll(async () => (await eventsOf(ids.s2)).map((e) => e.idempotency_key), { timeout: 30_000 }).toEqual([key]);
    await expect.poll(async () => ((await readStore(page, "outbox")) ?? []).length, { timeout: 30_000 }).toBe(0);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test("a request that never answers does not block the next send", async ({ browser, baseURL }) => {
  const { ctx, page, errors } = await open(browser, baseURL, "sales2", 19);
  try {
    await page.goto("/canvass/phone");
    await ready(page, ids.s3);
    let posts = 0;
    await page.route(new RegExp(`/api/canvass/buildings/${ids.s3}/events`), (route) => {
      posts++;
      if (posts === 1) return; // the first send is never answered
      void route.continue();
    });
    await row(page, ids.s3).click();
    await expect(doorSheet(page)).toContainText(short(ids.s3));
    await tile(page, "No answer").click();
    await expect.poll(() => posts, { timeout: 10_000 }).toBe(1);
    expect(await eventsOf(ids.s3)).toEqual([]);
    // The limit (30 s) ends the wait as a network error: the item is kept with a backoff and the page is free to send again.
    await expect.poll(async () => ((await readStore(page, "outbox")) as Array<{ attempts: number }>)[0]?.attempts, { timeout: 60_000 }).toBe(1);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect.poll(async () => (await eventsOf(ids.s3)).length, { timeout: 30_000 }).toBe(1);
    await expect.poll(async () => ((await readStore(page, "outbox")) ?? []).length, { timeout: 30_000 }).toBe(0);
    expect(posts).toBeGreaterThanOrEqual(2);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test("Do not knock with no reason warns once, then a second press queues it with the reason not recorded", async ({ browser, baseURL }) => {
  const { ctx, page, errors } = await open(browser, baseURL, "sales", 20);
  try {
    await page.goto("/canvass/phone");
    await ready(page, ids.d1);
    await ctx.setOffline(true);
    await row(page, ids.d1).click();
    await expect(doorSheet(page)).toContainText(short(ids.d1));
    await page.locator("#kit-dnk-b").click();
    const sheet = page.locator('[data-sh-pop="P-100"]');
    const press = sheet.getByRole("button", { name: "Mark do not knock", exact: true });
    await press.click();
    await expect(sheet).toContainText("Press Mark do not knock again to Acknowledge.");
    expect(((await readStore(page, "outbox")) ?? []).filter((q) => (q as { buildingId: string }).buildingId === ids.d1 && (q as { dnk: boolean }).dnk).length).toBe(0);
    // Nothing is blocked: the second press queues it with no reason, and it carries the acknowledgement.
    await press.click();
    await expect(sheet).toHaveCount(0);
    await expect(row(page, ids.d1)).toHaveClass(/is-dnk/);
    const queued = ((await readStore(page, "outbox")) as Array<{ buildingId: string; dnk: boolean; body: string }>).filter((q) => q.buildingId === ids.d1 && q.dnk);
    expect(queued.length).toBe(1);
    const sent = JSON.parse(queued[0]!.body) as { dnkReason?: string; acknowledge?: string[] };
    expect(sent.dnkReason).toBeUndefined();
    expect(sent.acknowledge?.length).toBe(1);
    await row(page, ids.d1).click();
    await expect(doorSheet(page)).toContainText("Do not knock is permanent."); // the reason reads "unknown" offline: the phone holds none
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});
