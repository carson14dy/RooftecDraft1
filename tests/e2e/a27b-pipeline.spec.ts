import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { expect, request as apiRequest, test, type APIRequestContext, type Page } from "@playwright/test";
import pg from "pg";

import { clientFor } from "./addresses";

// A27b: signed in as the Owner, /pipeline's Board (a drop opens the Move sheet, Cancel moves nothing, Move moves the job and its step), a drop the
// domain refuses, the lead work list (an opportunity lead with its wait timer; a Leads-step job with its last contact and next visit), the row
// menu's Retire and the Archive's Restore, and the Move sheet's keyboard. Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

test.use({ actionTimeout: 15_000 });

const client = clientFor("a27b-pipeline");
const stamp = Date.now();
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

// Five jobs, all in Leads at the start. Alpha is moved; Bravo is retired; Charlie has a logged call and a booked visit; Delta is on hold at the
// Agreement stage (a move back to Leads would reset it); Echo has nothing logged.
const JOBS = [
  { name: "Quillon Brandvold", due: day(20) },
  { name: "Tamsin Rauhauser", due: day(21) },
  { name: "Odessa Kvanbeck", due: day(22), call: true },
  { name: "Hollis Pruitt", due: day(23), held: true },
  { name: "Marlo Ekdahl", due: day(24) },
];
const [ALPHA, BRAVO, CHARLIE, DELTA, ECHO] = JOBS as [(typeof JOBS)[0], (typeof JOBS)[0], (typeof JOBS)[0], (typeof JOBS)[0], (typeof JOBS)[0]];
const INQUIRY_ADDRESS = "4410 Storm Test Way";

let owner = { email: "", password: "" };
let db: pg.Pool;
const ids = new Map<string, { id: string; jobNumber: string }>();

/** What the design samples (the same scan as A27a's). */
function designSample(): { words: string[]; money: string[] } {
  const reg = readFileSync(new URL("../../fixtures/canvas/registry.ts", import.meta.url), "utf8");
  const at = reg.indexOf("const CUSTOMERS = [");
  const block = reg.slice(at, reg.indexOf("];", at));
  const regNames = [...block.matchAll(/name: '([^']+)'/g)].map((m) => m[1]!).filter((n) => n !== "DeYoung Contracting");
  const jobs = (reg.match(/P-10\d\d/g) ?? []).filter((id) => id !== "P-1001");
  const logic = readFileSync(new URL("../../app/sample/pipeline-design.ts", import.meta.url), "utf8");
  const page = readFileSync(new URL("../../design/canvas/v1/Pipeline.dc.html", import.meta.url), "utf8");
  const money = [...new Set([...(reg.match(/\$\d[\d,]*(?:\.\d\d)?/g) ?? []), ...(logic.match(/\$\d[\d,]*(?:\.\d\d)?/g) ?? []), ...(page.match(/\$\d[\d,]*(?:\.\d\d)?/g) ?? [])])];
  const words = [
    "Lindgren", "Larkspur", "Morgan Tate", ...regNames, ...jobs,
    "November 14", "10:12", "Thu 7:05 pm", "Nov 5", "Nov 9", "Reply overdue since", "Waiting on Carson", "Release unknown", "Not ready: 4 lines",
    "1 punch item open", "Contract unknown", "Aspen Ridge", "Carson DeYoung edited it at 10:09 am",
  ];
  return { words: [...new Set(words)], money };
}

test.beforeAll(async ({ baseURL }) => {
  db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  owner = { email: `a27b-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", `E2E A27b Roofing ${stamp}`, "--email", owner.email, "--name", "A27b Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  await anon.dispose();

  const api = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(2) } });
  expect((await api.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  for (const [i, j] of JOBS.entries()) {
    const res = await api.post("/api/projects", {
      data: {
        idempotencyKey: randomUUID(),
        workType: "replacement",
        leadSource: "referral",
        nextAction: "Inspect",
        nextActionDue: j.due,
        contact: { name: j.name },
        property: { addressLine: `${900 + i} Board Test Ave`, city: "Sioux Falls", lat: 43.56 + i / 1000, lng: -96.75, locationSource: "manual_pin" },
      },
    });
    expect(res.ok(), `project ${res.status()}`).toBe(true);
    const p = ((await res.json()) as { project: { id: string } }).project;
    ids.set(j.name, { id: p.id, jobNumber: "" });
    if (j.call) {
      expect((await api.post(`/api/projects/${p.id}/calls`, { data: { outcome: "answered", note: "synthetic call" } })).ok()).toBe(true);
      const at = new Date(Date.now() + 3 * 86_400_000).toISOString();
      expect((await api.post(`/api/projects/${p.id}/appointments`, { data: { startsAt: at } })).ok()).toBe(true);
    }
    if (j.held) {
      const s = await db.query<{ stage_key: string; revision: number }>("select stage_key, revision from project_stage_status where project_id = $1 order by stage_key limit 1", [p.id]);
      expect(s.rows[0], "a stage row").toBeTruthy();
      const r = await api.post(`/api/projects/${p.id}/stages/${s.rows[0]!.stage_key}`, { data: { state: "held", revision: s.rows[0]!.revision } });
      expect(r.ok(), `hold ${r.status()}`).toBe(true);
    }
  }
  // An opportunity lead (A19): no route creates one, so it is inserted for the company, as the integration tests do.
  const co = await db.query<{ company_id: string }>("select company_id from project where id = $1", [ids.get(ALPHA.name)!.id]);
  await db.query("insert into inquiry (company_id, address_line, city, source_kind, received_at) values ($1, $2, 'Sioux Falls', 'storm_opportunity', now() - interval '3 days')", [co.rows[0]!.company_id, INQUIRY_ADDRESS]);
  // The job numbers are read from the list itself (the create answer's field name is not relied on).
  const list = (await (await api.get("/api/pipeline?chip=all&sort=due")).json()) as { rows: { id: string; jobNumber: string }[] };
  for (const v of ids.values()) v.jobNumber = list.rows.find((r) => r.id === v.id)?.jobNumber ?? "";
  for (const [n, v] of ids) expect(v.jobNumber, `job number of ${n}`).toMatch(/^P-\d+$/);
  await api.dispose();
});

test.afterAll(async () => {
  await db?.end();
});

type PipeRow = { id: string; step: string; jobNumber: string; retired?: boolean };
const stepsOf = async (api: APIRequestContext) => {
  const body = (await (await api.get("/api/pipeline?chip=all&sort=due")).json()) as { rows: PipeRow[] };
  return new Map(body.rows.map((r) => [r.id, r.step]));
};

async function signIn(page: Page) {
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(owner.email);
  await page.getByLabel("Password", { exact: true }).fill(owner.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/:\d+\/$/); // A26: the Owner/Admin signs in to the Dashboard
  await page.goto("/pipeline");
  await expect(page).toHaveURL(/\/pipeline$/);
  await expect(page.getByRole("heading", { level: 1, name: "Pipeline" })).toBeVisible();
}

const column = (page: Page, group: string) => page.locator("section.pg-col").filter({ has: page.locator(`#pg-col-${group}`) });
const card = (page: Page, who: { name: string }) => page.locator("li.pg-cd", { hasText: ids.get(who.name)!.jobNumber });
/** Picks a card up by its own title and drops it on a column, with real mouse moves (the page listens for HTML5 drag events). */
async function dragCard(page: Page, who: { name: string }, group: string) {
  const handle = card(page, who).locator("a.pg-ca");
  await handle.scrollIntoViewIfNeeded();
  const col = column(page, group).locator("h3.pg-ch");
  await col.scrollIntoViewIfNeeded();
  await handle.scrollIntoViewIfNeeded();
  const from = (await handle.boundingBox())!;
  await page.mouse.move(from.x + 20, from.y + 8);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, from.y + 30, { steps: 4 });
  const to = (await col.boundingBox())!;
  await page.mouse.move(to.x + 30, to.y + 10, { steps: 12 });
  await page.mouse.move(to.x + 32, to.y + 12, { steps: 2 });
  await page.mouse.up();
}

async function showBoard(page: Page) {
  await page.getByRole("button", { name: "Board", exact: true }).click();
  await expect(page.locator("section.pg-col")).toHaveCount(6);
}

test("the Owner's board: a drop opens the Move sheet, Cancel keeps the card, Move moves it; a refused drop shows its reason", async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  const ctx = await browser.newContext({ baseURL, extraHTTPHeaders: client(3) });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  try {
    await signIn(page);
    const api = await apiRequest.newContext({ baseURL, storageState: await ctx.storageState(), extraHTTPHeaders: client(3) });
    const alpha = ids.get(ALPHA.name)!;
    const delta = ids.get(DELTA.name)!;
    expect((await stepsOf(api)).get(alpha.id)).toBe("leads");

    await showBoard(page);
    await expect(column(page, "leads").locator("li.pg-cd", { hasText: alpha.jobNumber })).toHaveCount(1);
    const dlg = page.getByRole("dialog");

    // A drop opens the Move sheet with the target chosen; Cancel moves nothing, and a reload shows the card where it was.
    await dragCard(page, ALPHA, "agreement");
    await expect(dlg).toBeVisible();
    await expect(dlg.getByRole("heading", { name: `Move ${alpha.jobNumber} to a step` })).toBeVisible();
    await expect(dlg.getByRole("button", { name: "Agreement", exact: true })).toHaveAttribute("aria-pressed", "true");
    await dlg.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(dlg).toHaveCount(0);
    await page.reload();
    await showBoard(page);
    await expect(column(page, "leads").locator("li.pg-cd", { hasText: alpha.jobNumber })).toHaveCount(1);
    await expect(column(page, "agreement").locator("li.pg-cd", { hasText: alpha.jobNumber })).toHaveCount(0);
    expect((await stepsOf(api)).get(alpha.id)).toBe("leads");

    // Drag again and press Move: the card is in the new column after a refresh, and the job's step changed.
    await dragCard(page, ALPHA, "agreement");
    await expect(dlg).toBeVisible();
    await dlg.getByRole("button", { name: "Move", exact: true }).click();
    await expect(dlg).toHaveCount(0);
    await expect.poll(async () => (await stepsOf(api)).get(alpha.id)).toBe("agreement");
    await page.reload();
    await showBoard(page);
    await expect(column(page, "agreement").locator("li.pg-cd", { hasText: alpha.jobNumber })).toHaveCount(1);
    await expect(column(page, "leads").locator("li.pg-cd", { hasText: alpha.jobNumber })).toHaveCount(0);

    // A drop that would undo work: Delta's Agreement stage is on hold, and a move back to Leads would reset it. Nothing is blocked (Carson, 2026-12-16):
    // Leads can be chosen, Move shows the warning and moves nothing yet, Cancel leaves the job, and Acknowledge sends the move again and it goes through.
    expect((await stepsOf(api)).get(delta.id)).toBe("agreement");
    await dragCard(page, DELTA, "leads");
    await expect(dlg).toBeVisible();
    await expect(dlg.getByRole("button", { name: /^Leads/ })).toBeEnabled();
    await expect(dlg.getByRole("button", { name: /^Leads/ })).toHaveAttribute("aria-pressed", "true");
    const warning = page.locator("[data-acknowledge-warnings]");
    await dlg.getByRole("button", { name: "Move", exact: true }).click();
    await expect(warning.locator('[data-warning="pipeline.move_resets_stage"]')).toContainText(/resets the agreement stage/i);
    await expect(dlg).toBeVisible();
    expect((await stepsOf(api)).get(delta.id)).toBe("agreement");
    await dlg.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(dlg).toHaveCount(0);
    expect((await stepsOf(api)).get(delta.id)).toBe("agreement");

    // Again, and this time Acknowledge: the move goes through and the job is in Leads.
    await dragCard(page, DELTA, "leads");
    await expect(dlg).toBeVisible();
    await dlg.getByRole("button", { name: "Move", exact: true }).click();
    await expect(warning.locator('[data-warning="pipeline.move_resets_stage"]')).toBeVisible();
    await warning.getByRole("button", { name: "Acknowledge", exact: true }).click();
    await expect(dlg).toHaveCount(0);
    await expect.poll(async () => (await stepsOf(api)).get(delta.id)).toBe("leads");
    const history = await api.get(`/api/projects/${delta.id}/history`);
    expect(JSON.stringify(await history.json())).toContain("Warning acknowledged");

    // The opportunity lead sits in the board's first column with a way to file it, not as a job.
    await expect(column(page, "leads")).toContainText(INQUIRY_ADDRESS);

    // Nothing of the design's sample data is on the page.
    const text = (await page.locator("#sv-main").innerText()).replace(/\s+/g, " ");
    const sample = designSample();
    for (const w of sample.words) expect(text, w).not.toContain(w);
    for (const m of sample.money) expect(text, m).not.toContain(m);
    expect(text).not.toMatch(/NaN|undefined|Invalid Date/);
    expect(errors).toEqual([]);
    await api.dispose();
  } finally {
    await ctx.close();
  }
});

test("the lead work list: an opportunity lead's wait timer, and a Leads-step job's last contact and next visit", async ({ browser, baseURL }) => {
  test.setTimeout(90_000);
  const ctx = await browser.newContext({ baseURL, extraHTTPHeaders: client(5) });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  try {
    await signIn(page);
    await page.goto("/pipeline#step=opportunity-leads");
    const opp = page.locator("table.pg-tb tbody tr", { hasText: INQUIRY_ADDRESS });
    await expect(opp).toHaveCount(1);
    // The wait is a number of business minutes, or "unknown": never a bare zero. Over 30 minutes it is flagged.
    const cells = opp.locator("td");
    const wait = (await cells.nth(1).innerText()).replace(/\s+/g, " ").trim();
    expect(wait).toMatch(/^(unknown|Waiting \d+ min|Waiting \d+ h( \d+ min)?)( ?, over 30 minutes)?$/);
    const minutes = /^Waiting (?:(\d+) h)? ?(?:(\d+) min)?/.exec(wait);
    if (minutes && Number(minutes[1] ?? 0) * 60 + Number(minutes[2] ?? 0) > 30) expect(wait).toContain("over 30 minutes");
    await expect(cells.nth(2)).toHaveText("Not recorded");
    await expect(cells.nth(3)).toHaveText("Not recorded");
    await expect(opp.getByRole("button", { name: /^File as a lead/ })).toBeVisible();

    // The Leads step: Charlie has a call and a booked visit; Echo has none.
    await page.goto("/pipeline#step=leads");
    const charlie = page.locator("table.pg-tb tbody tr", { hasText: ids.get(CHARLIE.name)!.jobNumber });
    await expect(charlie).toHaveCount(1);
    const c = charlie.locator("td");
    await expect(c.nth(2)).not.toHaveText(/None logged|unknown|Not recorded/);
    await expect(c.nth(3)).not.toHaveText(/None booked|unknown|Not recorded/);
    const echo = page.locator("table.pg-tb tbody tr", { hasText: ids.get(ECHO.name)!.jobNumber });
    await expect(echo.locator("td").nth(2)).toHaveText("None logged");
    await expect(echo.locator("td").nth(3)).toHaveText("None booked");

    const text = (await page.locator("#sv-main").innerText()).replace(/\s+/g, " ");
    const sample = designSample();
    for (const w of sample.words) expect(text, w).not.toContain(w);
    for (const m of sample.money) expect(text, m).not.toContain(m);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test("the row menu's Retire takes a job to the Archive, Restore brings it back; the Move sheet traps focus and Esc returns it", async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  const ctx = await browser.newContext({ baseURL, extraHTTPHeaders: client(6) });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  try {
    await signIn(page);
    const bravo = ids.get(BRAVO.name)!;
    const row = (job: { jobNumber: string }) => page.locator("li.pg-row", { hasText: job.jobNumber });
    const dlg = page.getByRole("dialog");

    // Keyboard: the row menu's "Move to step…" opens the sheet, Tab stays inside it, Esc closes it and focus returns to the row's More button.
    const more = page.locator(`#pg-more-${bravo.jobNumber}`);
    await expect(row(bravo)).toHaveCount(1);
    await more.focus();
    await page.keyboard.press("Enter");
    await page.getByRole("menuitem", { name: "Move to step…" }).click();
    await expect(dlg).toBeVisible();
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press("Tab");
      expect(await dlg.evaluate((d) => d.contains(document.activeElement)), `Tab ${i} left the sheet`).toBe(true);
    }
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press("Shift+Tab");
      expect(await dlg.evaluate((d) => d.contains(document.activeElement)), `Shift+Tab ${i} left the sheet`).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(dlg).toHaveCount(0);
    expect(await page.evaluate(() => document.activeElement?.id)).toBe(`pg-more-${bravo.jobNumber}`);

    // Retire: row menu, then a reason; the job leaves the open list and shows under Lost & Dead.
    await more.click();
    await page.getByRole("menuitem", { name: "Retire…" }).click();
    await expect(dlg.getByRole("heading", { name: `Retire ${bravo.jobNumber}` })).toBeVisible();
    await dlg.getByRole("button", { name: "Retire", exact: true }).click();
    await expect(dlg).toContainText("Choose a reason.");
    await dlg.getByRole("button", { name: "Not interested", exact: true }).click();
    await dlg.getByRole("button", { name: "Retire", exact: true }).click();
    await expect(dlg).toHaveCount(0);
    await expect(row(bravo)).toHaveCount(0);
    const api = await apiRequest.newContext({ baseURL, storageState: await ctx.storageState(), extraHTTPHeaders: client(6) });
    expect((await stepsOf(api)).has(bravo.id)).toBe(false);

    await page.goto("/pipeline#step=lost-dead");
    await page.reload();
    await expect(row(bravo)).toHaveCount(1);
    await expect(row(bravo)).toContainText(/Lost|Dead|reason/i);

    // Restore: words are needed; the job is back in the open list.
    await row(bravo).getByRole("button", { name: /^Restore/ }).click();
    await expect(dlg.getByRole("heading", { name: `Restore ${bravo.jobNumber}` })).toBeVisible();
    await dlg.getByRole("button", { name: "Restore", exact: true }).click();
    await expect(dlg).toContainText("Enter a reason.");
    await dlg.getByLabel(/Why is it coming back/).fill("The customer called back");
    await dlg.getByRole("button", { name: "Restore", exact: true }).click();
    await expect(dlg).toHaveCount(0);
    await expect.poll(async () => (await stepsOf(api)).has(bravo.id)).toBe(true);
    await page.goto("/pipeline");
    await page.reload();
    await expect(row(bravo)).toHaveCount(1);

    expect(errors).toEqual([]);
    await api.dispose();
  } finally {
    await ctx.close();
  }
});
