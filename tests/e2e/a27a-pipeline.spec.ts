import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { expect, request as apiRequest, test, type Page } from "@playwright/test";
import pg from "pg";

// A27a: signed in as the Owner, /pipeline shows the stage strip, the chip counts and the jobs list on the seeded jobs. Each chip narrows the rows to its
// subset, a sort reorders them, and nothing of the design's sample data reaches the page. Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

test.use({ actionTimeout: 15_000 });

const RUN = 1 + Math.floor(Math.random() * 250);
const client = (n: number) => ({ "x-forwarded-for": `10.96.${n}.${RUN}` });
const stamp = Date.now();

// Five jobs. The Owner is accountable for the ones not given to the General contractor ("mine").
// due: the next action's date, in days from today (wide margins, so the company's time zone cannot move a job across "today").
// Rauhauser is overdue; the others are in the future.
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const JOBS = [
  { name: "Quillon Brandvold", due: day(20), gc: true }, //             no flag
  { name: "Tamsin Rauhauser", due: day(-20), gc: false }, //            mine, overdue
  { name: "Odessa Kvanbeck", due: day(36), gc: false, draft: true }, // mine, waiting (a draft quote)
  { name: "Hollis Pruitt", due: day(31), gc: true, held: true }, //     held
  { name: "Marlo Ekdahl", due: day(53), gc: false }, //                mine
];
const names = (...i: number[]) => i.map((k) => JOBS[k]!.name);
const BY_DUE = names(1, 0, 3, 2, 4);

let owner = { email: "", password: "" };
let db: pg.Pool;

/** What the design samples: its registry's customer names and job numbers and dollar figures, and the Pipeline page's own sample strings. */
function designSample(): { words: string[]; money: string[] } {
  const reg = readFileSync(new URL("../../fixtures/canvas/registry.ts", import.meta.url), "utf8");
  const at = reg.indexOf("const CUSTOMERS = [");
  const block = reg.slice(at, reg.indexOf("];", at));
  const regNames = [...block.matchAll(/name: '([^']+)'/g)].map((m) => m[1]!).filter((n) => n !== "DeYoung Contracting");
  const jobs = (reg.match(/P-10\d\d/g) ?? []).filter((id) => id !== "P-1001");
  const logic = readFileSync(new URL("../../app/ui/legacy/Pipeline.logic.ts", import.meta.url), "utf8");
  const page = readFileSync(new URL("../../design/canvas/v1/Pipeline.dc.html", import.meta.url), "utf8");
  const money = [...new Set([...(reg.match(/\$\d[\d,]*(?:\.\d\d)?/g) ?? []), ...(logic.match(/\$\d[\d,]*(?:\.\d\d)?/g) ?? []), ...(page.match(/\$\d[\d,]*(?:\.\d\d)?/g) ?? [])])];
  const words = [
    "Lindgren", "Larkspur", "Morgan Tate", ...regNames, ...jobs,
    "November 14", "10:12", "Thu 7:05 pm", "Nov 5", "Nov 9", "Reply overdue since", "Waiting on Carson", "Release unknown", "Not ready: 4 lines",
    "1 punch item open", "Contract unknown", "Aspen Ridge",
  ];
  return { words: [...new Set(words)], money };
}

const groupOf: Record<string, string> = {
  "opportunity-leads": "Opportunity Leads", leads: "Leads", inspection: "Leads", quote: "Bids", proposal: "Bids", agreement: "Agreement",
  materials: "Install", install: "Install", closeout: "Closeout", paid: "Closeout", "follow-up": "Closeout", "lost-dead": "Lost & Dead",
};

test.beforeAll(async ({ baseURL }) => {
  db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  owner = { email: `a27a-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E A27a Roofing", "--email", owner.email, "--name", "A27a Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  await anon.dispose();

  const api = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(2) } });
  expect((await api.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  const invite = await (await api.post("/api/members", { data: { email: `a27a-gc-${stamp}@rooftec.test`, name: "A27a GC", role: "general_contractor" } })).json();
  const gcId = invite.member?.user_id as string;
  expect(gcId, `member answer ${JSON.stringify(invite)}`).toBeTruthy();
  // The General contractor sets a password, which makes the member active (a job can be given to an active member only).
  const gcAnon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(4) } });
  expect((await gcAnon.post("/api/auth/reset-password", { data: { token: invite.setPasswordToken, newPassword: `E2e-${randomUUID().slice(0, 8)}-gc` } })).ok()).toBe(true);
  await gcAnon.dispose();

  for (const [i, j] of JOBS.entries()) {
    const res = await api.post("/api/projects", {
      data: {
        idempotencyKey: randomUUID(),
        workType: "replacement",
        leadSource: "referral",
        nextAction: "Inspect",
        nextActionDue: j.due,
        ...(j.gc ? { accountableUserId: gcId } : {}),
        contact: { name: j.name },
        property: { addressLine: `${800 + i} Pipe Test Ave`, city: "Sioux Falls", lat: 43.55 + i / 1000, lng: -96.74, locationSource: "manual_pin" },
      },
    });
    expect(res.ok(), `project ${res.status()}`).toBe(true);
    const id = ((await res.json()) as { project: { id: string } }).project.id;
    if (j.draft) {
      // A draft quote version waits on an approval: the job is "waiting on the Owner".
      const m = await (await api.get(`/api/projects/${id}/measurements`)).json();
      const house = (await (await api.post(`/api/properties/${m.property.id}/structures`, { data: { name: "House", kind: "house" } })).json()).id as string;
      const sec = (await (await api.post(`/api/structures/${house}/sections`, { data: { name: "A main", pitch: "6.00", pitchLabel: "measured", pitchSource: "synthetic pitch gauge", stories: 1, layers: 1, system: "asphalt_shingle" } })).json()).id as string;
      expect((await api.post(`/api/projects/${id}/measurements`, { data: { kind: "roof_area", sectionId: sec, value: "2500", method: "sloped_area_on_roof", source: "synthetic tape" } })).ok()).toBe(true);
      const q = await api.post(`/api/projects/${id}/quote-versions`, { data: { idempotencyKey: randomUUID(), expectedHeadVersionId: null, pricing: { mode: "final-entered", total: "9250.00" } } });
      expect(q.ok(), `quote ${q.status()}`).toBe(true);
    }
    if (j.held) {
      const s = await db.query<{ stage_key: string; revision: number }>("select stage_key, revision from project_stage_status where project_id = $1 order by stage_key limit 1", [id]);
      expect(s.rows[0], "a stage row").toBeTruthy();
      const r = await api.post(`/api/projects/${id}/stages/${s.rows[0]!.stage_key}`, { data: { state: "held", revision: s.rows[0]!.revision } });
      expect(r.ok(), `hold ${r.status()}`).toBe(true);
    }
  }
  await api.dispose();
});

test.afterAll(async () => {
  await db?.end();
});

const rowNames = async (page: Page) => {
  const li = page.locator("li.pg-row");
  const texts = await li.allInnerTexts();
  return texts.map((t) => JOBS.find((j) => t.includes(j.name))?.name ?? `?${t}`);
};

test("the Owner's /pipeline: strip, chips, rows and sort on the seeded jobs, no design sample, real date line", async ({ browser, baseURL }) => {
  test.setTimeout(90_000);
  const ctx = await browser.newContext({ baseURL, extraHTTPHeaders: client(3) });
  const page = await ctx.newPage();
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  try {
    await page.goto("/sign-in");
    await page.getByLabel("Email").fill(owner.email);
    await page.getByLabel("Password", { exact: true }).fill(owner.password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/:\d+\/$/); // A26: the Owner/Admin signs in to the Dashboard
    await page.goto("/pipeline");
    await expect(page).toHaveURL(/\/pipeline$/);
    await expect(page.getByRole("heading", { level: 1, name: "Pipeline" })).toBeVisible();

    // The jobs list: all five seeded jobs, with their customers and addresses.
    const rows = page.locator("li.pg-row");
    await expect(rows).toHaveCount(5);
    for (const j of JOBS) await expect(page.locator("li.pg-row", { hasText: j.name })).toHaveCount(1);
    await expect(rows.first()).toContainText("Pipe Test Ave");
    await expect(page.getByText("5 open")).toBeVisible();

    // The stage strip: its counts match the seeded jobs (the groups each job's step falls in, read from the same list's API answer).
    const api = await apiRequest.newContext({ baseURL, storageState: await ctx.storageState(), extraHTTPHeaders: client(3) });
    const body = (await (await api.get("/api/pipeline?chip=all&sort=due")).json()) as { rows: { step: string }[]; chips: Record<string, number> };
    await api.dispose();
    const expected = new Map<string, number>();
    for (const r of body.rows) expected.set(groupOf[r.step]!, (expected.get(groupOf[r.step]!) ?? 0) + 1);
    expect([...expected.values()].reduce((a, b) => a + b, 0)).toBe(5);
    // Three jobs have no quote or stage work (Leads); the draft quote puts one in Bids; the held stage is the Agreement stage (the first by key).
    expect(Object.fromEntries(expected)).toEqual({ Leads: 3, Bids: 1, Agreement: 1 });
    const strip = page.getByRole("list", { name: /Five stages in order/ });
    for (const g of ["Leads", "Bids", "Agreement", "Install", "Closeout", "Lost & Dead"]) {
      const n = expected.get(g) ?? 0;
      await expect(strip.locator(`a[aria-label^="${g}: ${n} ${n === 1 ? "job" : "jobs"},"]`), `${g} ${n}`).toHaveCount(1);
    }

    // The chips and their counts; each one narrows the rows to its subset.
    const chip = (label: string, n: number) => page.getByRole("button", { name: new RegExp(`^${label}, ${n} ${n === 1 ? "job" : "jobs"}$`) });
    await expect(chip("All open", 5)).toHaveAttribute("aria-pressed", "true");
    await expect(chip("Mine", 3)).toContainText("3");
    await expect(chip("Waiting on the Owner", 1)).toContainText("1");
    await expect(chip("Next action overdue", 1)).toContainText("1");
    await expect(chip("Held", 1)).toContainText("1");
    const subsets: [string, number, string[]][] = [
      ["Mine", 3, names(1, 2, 4)],
      ["Waiting on the Owner", 1, names(2)],
      ["Next action overdue", 1, names(1)],
      ["Held", 1, names(3)],
    ];
    for (const [label, n, who] of subsets) {
      await chip(label, n).click();
      await expect(chip(label, n)).toHaveAttribute("aria-pressed", "true");
      await expect.poll(async () => [...(await rowNames(page))].sort(), { message: label }).toEqual([...who].sort());
    }
    await chip("All open", 5).click();
    await expect(rows).toHaveCount(5);

    // A sort change reorders the rows: Due date puts the overdue job first and the latest date last.
    const before = await rowNames(page);
    await page.locator("#pg-sort-b").click();
    await page.getByRole("menuitemradio", { name: "Due date" }).click();
    await expect.poll(() => rowNames(page)).toEqual(BY_DUE);
    expect(before.slice().sort()).toEqual(BY_DUE.slice().sort());
    await page.locator("#pg-sort-b").click();
    await page.getByRole("menuitemradio", { name: "Last worked" }).click();
    await expect.poll(async () => (await rowNames(page)).join("|")).not.toBe(BY_DUE.join("|"));

    // The date line and the as-of time are real values after mount.
    const main = page.locator("#sv-main");
    await expect(main).toContainText(/(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), [A-Z][a-z]+ \d{1,2} · \d{1,2}:\d{2} [ap]m/);
    const dateLine = await main.getByText(/· \d{1,2}:\d{2} [ap]m/).first().innerText();
    // The as-of chip is the design's offline chip: it is absent while the browser is online.
    await expect(main.getByText(/^As of /)).toHaveCount(0);

    // Nothing of the design's sample data is on the page. The date line is real and checked above, so it is left out of this scan.
    const text = (await main.innerText()).replace(/\s+/g, " ").replace(dateLine.replace(/\s+/g, " "), "");
    const sample = designSample();
    for (const w of sample.words) expect(text, w).not.toContain(w);
    for (const m of sample.money) expect(text, m).not.toContain(m);
    expect(text).not.toMatch(/NaN|undefined|Invalid Date/);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test("K2: when the list cannot load, Retry reloads it and focus stays on the jobs panel", async ({ browser, baseURL }) => {
  test.setTimeout(60_000);
  const ctx = await browser.newContext({ baseURL, extraHTTPHeaders: client(4) });
  const page = await ctx.newPage();
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  let fail = true;
  await page.route("**/api/pipeline**", (r) => (fail ? r.fulfill({ status: 500, body: "{}" }) : r.continue()));
  try {
    await page.goto("/sign-in");
    await page.getByLabel("Email").fill(owner.email);
    await page.getByLabel("Password", { exact: true }).fill(owner.password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).not.toHaveURL(/\/sign-in/);
    if (!/\/pipeline$/.test(page.url())) await page.goto("/pipeline");
    const retry = page.locator("#pg-jobs").getByRole("button", { name: "Retry", exact: true });
    await expect(retry).toBeVisible();
    fail = false;
    await retry.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("li.pg-row")).toHaveCount(JOBS.length);
    expect(await page.evaluate(() => document.activeElement?.id)).toBe("pg-jobs");
  } finally {
    await ctx.close();
  }
});
