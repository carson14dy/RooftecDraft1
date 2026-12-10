import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { type APIRequestContext, type Page, expect, request as apiRequest, test } from "@playwright/test";
import pg from "pg";

// A26: signed in as the Owner, `/` shows the Approvals card (a quote draft waiting, linked to its job), the Paperwork dates card (the SD and FTC
// windows of an executed agreement, its provisional lien deadline and an approved quote's valid-until, in that order) and the clock banner naming the
// job with the real end times in the company's zone. No design sample text, no console error, and the two cards stay clear of their neighbours from
// phone to desktop widths. Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

const RUN = 1 + Math.floor(Math.random() * 250);
const client = (n: number) => ({ "x-forwarded-for": `10.97.${n}.${RUN}` });
const stamp = Date.now();

let owner = { email: "", password: "" };
let companyId = "";
let tz = "America/Chicago";
let db: pg.Pool;
let waiting = { id: "", jobNumber: "" }; // the job with a quote draft waiting for approval
let signed = { id: "", jobNumber: "" }; // the job with an approved quote and an executed agreement
let sdAt = new Date();
let ftcDay = "";

const fmt = (d: Date, zone: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: zone, ...o }).format(d);
/** "Wed 3:47 pm": the weekday and clock time of an instant in a zone, as the banner words it. */
const weekdayTime = (d: Date, zone: string) => `${fmt(d, zone, { weekday: "short" })} ${fmt(d, zone, { hour: "numeric", minute: "2-digit", hour12: true }).toLowerCase()}`;
/** "Sun Dec 13, 12:47 am": the Paperwork row's date for an instant. */
const rowWhen = (d: Date, zone: string) => `${fmt(d, zone, { weekday: "short", month: "short", day: "numeric" }).replace(",", "")}, ${fmt(d, zone, { hour: "numeric", minute: "2-digit", hour12: true }).toLowerCase()}`;
const dayOf = (d: Date, zone: string) => new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

async function signIn(page: Page): Promise<void> {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(owner.email);
  await page.getByLabel("Password", { exact: true }).fill(owner.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/sign-in"));
}

/** A measured roof and a quote version prepared on the job (a draft); approved when asked. */
async function quote(api: APIRequestContext, id: string, approve: boolean): Promise<void> {
  const m = await (await api.get(`/api/projects/${id}/measurements`)).json();
  const house = (await (await api.post(`/api/properties/${m.property.id}/structures`, { data: { name: "House", kind: "house" } })).json()).id as string;
  const sec = (await (await api.post(`/api/structures/${house}/sections`, { data: { name: "A main", pitch: "6.00", pitchLabel: "measured", pitchSource: "synthetic pitch gauge", stories: 1, layers: 1, system: "asphalt_shingle" } })).json()).id as string;
  expect((await api.post(`/api/projects/${id}/measurements`, { data: { kind: "roof_area", sectionId: sec, value: "2500", method: "sloped_area_on_roof", source: "synthetic tape" } })).ok()).toBe(true);
  const q = await api.post(`/api/projects/${id}/quote-versions`, { data: { idempotencyKey: randomUUID(), expectedHeadVersionId: null, pricing: { mode: "final-entered", total: "9250.00" } } });
  expect(q.ok(), `quote ${q.status()}`).toBe(true);
  if (!approve) return;
  const v = ((await q.json()) as { version: { id: string } }).version.id;
  const d = await (await api.get(`/api/quote-versions/${v}`)).json();
  const a = await api.post(`/api/quote-versions/${v}/approve`, { data: { revision: d.version.revision, snapshotSha256: d.hashes.snapshotSha256 } });
  expect(a.ok(), `approve ${a.status()}`).toBe(true);
}

test.beforeAll(async ({ baseURL }) => {
  db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  owner = { email: `a26-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E A26 Roofing", "--email", owner.email, "--name", "A26 Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  await anon.dispose();

  const api = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(2) } });
  expect((await api.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  companyId = ((await (await api.get("/api/company")).json()) as { id: string }).id;
  tz = (await db.query<{ time_zone: string }>("select time_zone from company where id = $1", [companyId])).rows[0]!.time_zone;

  const make = async (name: string, addr: string, lat: number) => {
    const res = await api.post("/api/projects", {
      data: {
        idempotencyKey: randomUUID(), workType: "replacement", leadSource: "referral", nextAction: "Inspect", nextActionDue: dayOf(new Date(), tz),
        contact: { name }, property: { addressLine: addr, city: "Sioux Falls", lat, lng: -96.74, locationSource: "manual_pin" },
      },
    });
    expect(res.ok(), `project ${res.status()}`).toBe(true);
    const id = ((await res.json()) as { project: { id: string } }).project.id;
    const jobNumber = (await db.query<{ job_number: number }>("select job_number from project where id = $1", [id])).rows[0]!.job_number;
    return { id, jobNumber: `P-${jobNumber}` };
  };
  waiting = await make("Wrenna Halvorsen", "901 Approval Test Ave", 43.561);
  signed = await make("Tobias Quillfeather", "902 Paperwork Test Ave", 43.562);
  await quote(api, waiting.id, false);
  await quote(api, signed.id, true);
  await api.dispose();

  // An executed agreement on the second job whose SD window ends in a few days at xx:47 (never the design's 2:10) and whose FTC window ends on a day that is not a Tuesday.
  sdAt = new Date(Date.now() + 3 * 86_400_000);
  sdAt.setUTCMinutes(47, 0, 0);
  for (let plus = 4; plus <= 8; plus++) {
    const d = new Date(Date.now() + plus * 86_400_000);
    if (fmt(d, tz, { weekday: "short" }) !== "Tue") { ftcDay = dayOf(d, tz); break; }
  }
  const userId = (await db.query<{ id: string }>("select id from auth_user where email = $1", [owner.email])).rows[0]!.id;
  const c = await db.connect();
  try {
    await c.query("begin");
    await c.query("set local session_replication_role = replica");
    const agreementId = randomUUID();
    const sha = "a".repeat(64);
    await c.query(
      `insert into agreement (id, company_id, project_id, option_id, version_id, version_number, quote_document_sha256, rules_pack_version, rules_pack_sha256, rules_pack_counsel, time_zone, paper_of_record,
         contract_sha256, notice_sha256, idempotency_key, request_sha256, approved_by, created_xact, state, executed_at, executed_by, executed_xact, execution_key, acceptance_evidence_id)
       values ($1, $2, $3, $4, $5, 1, $6, 'synthetic-1', $6, 'pending counsel', $9, 'rooftec_pdf', $6, $6, $7, $6, $8, 1, 'executed', now(), $8, 1, $10, $11)`,
      [agreementId, companyId, signed.id, randomUUID(), randomUUID(), sha, "synthetic-" + stamp, userId, tz, "exec-" + stamp, randomUUID()],
    );
    await c.query(
      `insert into deadline_clock (company_id, agreement_id, kind, trigger, starts_at, start_local_day, due_at, due_local_day, rule, rules_pack_version, rules_pack_sha256, created_by, created_xact)
       values ($1, $2, 'sd_signing', 'executed_at', now(), current_date, $3::timestamptz, ($3::timestamptz at time zone $6)::date, '{}'::jsonb, 'synthetic-1', $4, $5, 1),
              ($1, $2, 'ftc', 'executed_at', now(), current_date, (($7::date + 1)::timestamp at time zone $6), $7::date, '{}'::jsonb, 'synthetic-1', $4, $5, 1)`,
      [companyId, agreementId, sdAt.toISOString(), sha, userId, tz, ftcDay],
    );
    await c.query("commit");
  } finally {
    c.release();
  }
});

test.afterAll(async () => {
  await db?.query("update company set time_zone = $2 where id = $1", [companyId, tz]).catch(() => undefined);
  await db?.end();
});

/** The design's own sample strings for these cards and the banner. */
const SAMPLES = ["P-1036", "P-1041", "P-1039", "P-1032", "Morgan", "Rate change", "Reply draft", "Owner override", "Sunday not counted", "Mon 2:10 pm", "Tue 11:59 pm", "Mon Nov 16", "Tue Nov 17"];

test("the Owner's Dashboard shows the waiting quote, the paperwork dates in order and the clock banner with real times, and no design sample", async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ baseURL, extraHTTPHeaders: client(3), viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error" && !/tiles\.openfreemap|ERR_FAILED|Failed to load resource/.test(m.text() + (m.location().url ?? ""))) problems.push(`console: ${m.text()}`);
  });
  try {
    await signIn(page);
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Dashboard");

    // Approvals: the quote draft waits on the Owner, and its row links to the job's quote.
    const appr = page.locator("section[data-s=approvals]");
    await expect(appr.getByRole("heading", { name: "Waiting on you" })).toBeVisible();
    const row = appr.getByRole("list", { name: /^Approvals/ }).getByRole("link", { name: new RegExp(`^Quote v1, ${waiting.jobNumber}`) });
    await expect(row).toBeVisible();
    await expect(row).toHaveAttribute("href", `/projects/${waiting.id}/quote`);
    await expect(row).toContainText("from A26 Owner");
    await expect(appr).not.toContainText("Nothing waits on your approval.");
    // The same draft is the Owner's own, in Drafts.
    await expect(appr.getByRole("list", { name: /^Drafts/ }).getByRole("link", { name: new RegExp(waiting.jobNumber) })).toContainText("Draft, waiting for approval");

    // Paperwork dates: SD, then FTC, then the unknown lien deadline last; the approved quote's valid-until has a row on its job.
    const dates = page.locator("section[data-s=dates]");
    await expect(dates.getByText("Soonest first", { exact: false })).toContainText(`times are ${tz === "America/Chicago" ? "Central" : ""}`);
    const list = dates.getByRole("list", { name: "Paperwork dates, soonest first" });
    await expect(list.getByRole("link", { name: new RegExp(`^${signed.jobNumber}, SD signing window ends`) })).toBeVisible();
    const labels = (await list.getByRole("link").allInnerTexts()).map((t) => t.replace(/\s+/g, " "));
    const at = (s: string) => labels.findIndex((t) => t.includes(s));
    expect(at("SD signing window ends"), labels.join(" | ")).toBeGreaterThanOrEqual(0);
    expect(at("SD signing window ends")).toBeLessThan(at("FTC cancellation window ends"));
    expect(at("FTC cancellation window ends")).toBeLessThan(at("Lien deadline"));
    expect(at("Quote valid until")).toBeGreaterThanOrEqual(0);
    expect(labels[at("SD signing window ends")]).toContain(rowWhen(sdAt, tz));
    expect(labels[at("Lien deadline")]).toMatch(/provisional/);
    expect(labels[at("Lien deadline")]).toMatch(/unknown/);
    await expect(dates).not.toContainText("No legal clock is running.");
    await expect(list.getByRole("link", { name: /SD signing window ends/ })).toHaveAttribute("href", `/projects/${signed.id}/agreement`);
    await expect(list.getByRole("link", { name: /Quote valid until/ })).toHaveAttribute("href", `/projects/${signed.id}/quote`);

    // The banner names the job whose window ends soonest, with its real ends in the company's zone.
    const banner = page.locator("a.sv-leg");
    await expect(banner).toHaveCount(1);
    await expect(banner).toHaveAttribute("href", `/projects/${signed.id}/agreement`);
    const text = (await banner.innerText()).replace(/\s+/g, " ").trim();
    expect(text).toBe(`${signed.jobNumber} can cancel until SD ${weekdayTime(sdAt, tz)} · FTC ${fmt(new Date(`${ftcDay}T12:00:00Z`), "UTC", { weekday: "short" })} 11:59 pm`);

    // No design sample reaches the page.
    const main = (await page.locator("#sv-main").innerText()).replace(/\s+/g, " ");
    for (const s of SAMPLES) expect(main, s).not.toContain(s);
    expect(main).not.toMatch(/NaN|undefined|\[object/);
    expect(problems).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test("a company in another time zone reads every date in its own zone", async ({ browser, baseURL }) => {
  const other = tz === "America/Los_Angeles" ? "America/New_York" : "America/Los_Angeles";
  const name = other === "America/New_York" ? "Eastern" : "Pacific";
  await db.query("update company set time_zone = $2 where id = $1", [companyId, other]);
  const ctx = await browser.newContext({ baseURL, extraHTTPHeaders: client(4), viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  try {
    await signIn(page);
    await page.goto("/");
    const dates = page.locator("section[data-s=dates]");
    await expect(dates).toContainText(`times are ${name}`);
    await expect(dates).not.toContainText("times are Central");
    const sd = dates.getByRole("link", { name: /SD signing window ends/ });
    await expect(sd).toContainText(rowWhen(sdAt, other));
    const text = (await page.locator("a.sv-leg").innerText()).replace(/\s+/g, " ");
    expect(text).toContain(`SD ${weekdayTime(sdAt, other)} · FTC`);
  } finally {
    await db.query("update company set time_zone = $2 where id = $1", [companyId, tz]);
    await ctx.close();
  }
});

test("the Approvals and Paperwork cards stay clear of their neighbours from phone to desktop widths", async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ baseURL, extraHTTPHeaders: client(5), viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  try {
    await signIn(page);
    for (const [width, height] of [[1440, 900], [1024, 768], [390, 844]] as const) {
      await page.setViewportSize({ width, height });
      await page.goto("/");
      await expect(page.locator("section[data-s=approvals]").getByRole("link", { name: new RegExp(waiting.jobNumber) }).first()).toBeVisible();
      await expect(page.locator("section[data-s=dates]").getByRole("link", { name: /SD signing window ends/ })).toBeVisible();
      const rects = await page.evaluate(() => [...document.querySelectorAll("#sv-main section.sv-card")].map((s) => {
        const b = s.getBoundingClientRect();
        return { id: s.getAttribute("data-s") ?? s.className, top: b.top, bottom: b.bottom, left: b.left, right: b.right, w: b.width, h: b.height };
      }));
      const mine = rects.filter((r) => r.id === "approvals" || r.id === "dates");
      expect(mine.map((r) => r.id).sort()).toEqual(["approvals", "dates"]);
      for (const a of mine) {
        expect(a.w, `${a.id} has a width at ${width}`).toBeGreaterThan(100);
        expect(a.h, `${a.id} has a height at ${width}`).toBeGreaterThan(40);
        expect(a.right, `${a.id} fits the screen at ${width}`).toBeLessThanOrEqual(width + 1);
        for (const b of rects) {
          if (b === a) continue;
          const apart = a.bottom <= b.top + 1 || b.bottom <= a.top + 1 || a.right <= b.left + 1 || b.right <= a.left + 1;
          expect(apart, `${a.id} overlaps ${b.id} at ${width}: ${JSON.stringify([a, b])}`).toBe(true);
        }
      }
    }
  } finally {
    await ctx.close();
  }
});
