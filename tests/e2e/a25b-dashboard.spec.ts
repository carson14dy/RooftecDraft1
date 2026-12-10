import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { expect, request as apiRequest, test } from "@playwright/test";
import pg from "pg";

// A25b: signed in as the Owner, `/` shows today's schedule and the week from seeded Calendar entries (A22's API) and the productivity counts from
// seeded jobs and a logged call. No design sample name, time or count reaches the page, the week's marker shows the real time after mount, and the
// page logs no console or hydration error. Dates are relative to today in the company's zone. Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

const RUN = 1 + Math.floor(Math.random() * 250);
const client = (n: number) => ({ "x-forwarded-for": `10.98.${n}.${RUN}` });
const stamp = Date.now();
const CUSTOMERS = ["Brindle Okonkwo", "Saskia Thorvald"];

let owner = { email: "", password: "" };
let tz = "America/Chicago";
let db: pg.Pool;

/** Today, and the Sunday-to-Saturday week holding it, in the company's zone (as YYYY-MM-DD). */
function zoneDays(): { today: string; sunday: string; saturday: string } {
  const f = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  const today = f(new Date());
  const [y, m, d] = today.split("-").map(Number);
  const dow = new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay();
  const at = (plus: number) => new Date(Date.UTC(y!, m! - 1, d! - dow + plus)).toISOString().slice(0, 10);
  return { today, sunday: at(0), saturday: at(6) };
}

/** The design's samples: registry names and job numbers and money, plus the Dashboard page's own sample strings. */
function designSample(): { words: string[]; money: string[] } {
  const text = readFileSync(new URL("../../fixtures/canvas/registry.ts", import.meta.url), "utf8");
  const at = text.indexOf("const CUSTOMERS = [");
  const block = text.slice(at, text.indexOf("];", at));
  const names = [...block.matchAll(/name: '([^']+)'/g)].map((m) => m[1]!).filter((n) => n !== "DeYoung Contracting");
  const jobs = (text.match(/P-10\d\d/g) ?? []).filter((id) => id !== "P-1001");
  const words = ["Lindgren", "Larkspur", "Now 10:12", "Nov 1–14", "October", ...names, ...jobs];
  return { words: [...new Set(words)], money: [...new Set(text.match(/\$\d[\d,]*(?:\.\d\d)?/g) ?? [])] };
}

test.beforeAll(async ({ baseURL }) => {
  db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  owner = { email: `a25b-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E A25b Roofing", "--email", owner.email, "--name", "A25b Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  await anon.dispose();

  const api = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(2) } });
  expect((await api.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  const company = (await (await api.get("/api/company")).json()) as { id: string };
  tz = (await db.query<{ time_zone: string }>("select time_zone from company where id = $1", [company.id])).rows[0]!.time_zone;

  const ids: string[] = [];
  for (const [i, name] of CUSTOMERS.entries()) {
    const res = await api.post("/api/projects", {
      data: {
        idempotencyKey: randomUUID(), workType: "replacement", leadSource: "referral", nextAction: "Inspect", nextActionDue: zoneDays().sunday,
        contact: { name }, property: { addressLine: `${800 + i} Sched Test Ave`, city: "Sioux Falls", lat: 43.56 + i / 1000, lng: -96.74, locationSource: "manual_pin" },
      },
    });
    expect(res.ok(), `project ${res.status()}`).toBe(true);
    ids.push(((await res.json()) as { project: { id: string } }).project.id);
  }
  // One call logged on a job: this month's "Calls logged" is 1.
  const call = await api.post(`/api/projects/${ids[0]}/calls`, { data: { outcome: "answered" } });
  expect(call.status(), "call").toBe(201);

  // Calendar entries: today's (two timed, two very short, one all day) and the week's other days (Sunday and Saturday, so a pick has something to show).
  const { today, sunday, saturday } = zoneDays();
  const event = (over: Record<string, unknown>) => ({ idempotencyKey: randomUUID(), kind: "office", startsOn: today, ...over });
  for (const e of [
    event({ kind: "install", title: "Zeta Install Crew", startTime: "09:00", endTime: "11:30" }),
    event({ kind: "inspection", title: "Zeta Roof Inspection", startTime: "14:00", endTime: "15:00" }),
    event({ title: "Zeta Quick Call", startTime: "12:00", endTime: "12:10" }),
    event({ title: "Zeta Zero Minutes", startTime: "16:30", endTime: "16:31" }),
    event({ title: "Zeta All Day Office" }),
    event({ title: "Zeta Sunday Visit", startsOn: sunday, startTime: "10:00", endTime: "11:00" }),
    event({ title: "Zeta Saturday Delivery", kind: "delivery", startsOn: saturday, startTime: "08:30", endTime: "09:30" }),
  ]) {
    const r = await api.post("/api/tools/calendar/events", { data: e });
    expect(r.status(), `event ${JSON.stringify(e)} -> ${await r.text()}`).toBe(201);
  }
  await api.dispose();
});

test.afterAll(async () => {
  await db?.end();
});

test("the Owner's Dashboard shows today's schedule, the week with a live Now marker, the productivity counts, and no design sample", async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ baseURL, extraHTTPHeaders: client(3), viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    // Failed tile requests are blocked on purpose above; anything else at error level is a problem.
    if (m.type() === "error" && !/tiles\.openfreemap|ERR_FAILED|Failed to load resource/.test(m.text() + (m.location().url ?? ""))) problems.push(`console: ${m.text()}`);
  });
  try {
    await page.goto("/sign-in");
    await page.getByLabel("Email").fill(owner.email);
    await page.getByLabel("Password", { exact: true }).fill(owner.password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/pipeline$/);

    await page.goto("/");
    await expect(page).toHaveURL(/:\d+\/$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Dashboard");
    const main = page.locator("#sv-main");

    // Day view: the timed events and the all-day entry are today's rows.
    for (const t of ["Zeta Install Crew", "Zeta Roof Inspection", "Zeta Quick Call", "Zeta Zero Minutes", "Zeta All Day Office"]) await expect(main.getByText(t).first()).toBeVisible();
    await expect(main.getByText("All day").first()).toBeVisible();
    // At 1440 x 900 the schedule box is tall enough to show a timed row without scrolling it: the 9 am install starts inside the box's visible rectangle.
    // (The design's box takes its height from the grid row, which the design's tall sample cards stretch; with a few real rows it collapsed to 64 px.)
    const calBox = (await page.locator("#sv-wk").boundingBox())!;
    const rowBox = (await page.locator("#sv-wk .sv-ev", { hasText: "Zeta Install Crew" }).first().boundingBox())!;
    expect(calBox.height, "the schedule box's height").toBeGreaterThanOrEqual(200);
    expect(rowBox.y, "the install row starts inside the schedule box").toBeGreaterThanOrEqual(calBox.y);
    // The 9 to 11:30 install is a tall block: its title and time lines (the top 40 px) are what must be in view.
    expect(rowBox.y + Math.min(rowBox.height, 40), "the install row's title and time are inside the schedule box").toBeLessThanOrEqual(calBox.y + calBox.height);
    // Other days' entries are not today's rows.
    await expect(main.getByText("Zeta Sunday Visit")).toHaveCount(0);
    await expect(main.getByText("Nothing scheduled today.")).toHaveCount(0);

    // The week view lists the whole week, the other days' entries included, and the Now marker reads the real clock.
    await page.getByRole("button", { name: "Week", exact: true }).click();
    await expect(page.getByRole("button", { name: "Week", exact: true })).toHaveAttribute("aria-pressed", "true");
    for (const t of ["Zeta Sunday Visit", "Zeta Saturday Delivery", "Zeta Install Crew", "Zeta All Day Office"]) await expect(main.getByText(t).first()).toBeVisible();
    const clock = await page.evaluate((zone) => new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit", hour12: false }).format(new Date()), tz);
    const marker = main.locator(".sv-agnow");
    await expect(marker).toHaveCount(1);
    const markText = ((await marker.innerText()) ?? "").trim();
    expect(markText).toMatch(/^Now \d{1,2}:\d\d$/);
    // Within a few minutes of the company-local clock (read separately, so a minute boundary may fall between the two).
    const mins = (s: string) => { const [h, m] = s.replace(/^Now /, "").split(":").map(Number); return (h! % 12) * 60 + m!; }; // the marker has no am or pm, so compare on a 12-hour dial
    const gap = Math.abs(mins(markText) - mins(clock));
    expect(Math.min(gap, 720 - gap)).toBeLessThanOrEqual(5);
    expect(markText).not.toBe("Now 10:12");

    // Productivity: two leads filed and one call logged this month.
    const prod = page.locator("section", { has: page.getByText("Leads filed") }).first();
    await expect(prod).toContainText("Leads filed");
    await expect(page.getByRole("link", { name: /^Leads filed: 2 done, 0 in/ }).or(page.getByRole("button", { name: /^Leads filed: 2 done, 0 in/ })).first()).toBeVisible();
    await expect(page.getByRole("link", { name: /^Calls logged: 1 done, 0 in/ }).or(page.getByRole("button", { name: /^Calls logged: 1 done, 0 in/ })).first()).toBeVisible();

    // Nothing of the design's sample data, and the clock banner's sample runs are not there either.
    const text = (await main.innerText()).replace(/\s+/g, " ");
    const sample = designSample();
    for (const w of sample.words) expect(text, w).not.toContain(w);
    for (const m of sample.money) expect(text, m).not.toContain(m);
    for (const s of ["Mon 2:10 pm", "Tue 11:59 pm", "Now 10:12", "Nov 1–14"]) expect(text, s).not.toContain(s);
    expect(text).not.toMatch(/NaN|undefined/);
    expect(problems).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test("picking a day in the strip shows that day's rows, in the day view and in the week view", async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ baseURL, extraHTTPHeaders: client(6), viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  const shots = process.env.A25B_SHOTS;
  try {
    await page.goto("/sign-in");
    await page.getByLabel("Email").fill(owner.email);
    await page.getByLabel("Password", { exact: true }).fill(owner.password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/pipeline$/);
    await page.goto("/");
    const main = page.locator("#sv-main");
    await expect(main.getByText("Zeta Install Crew").first()).toBeVisible();
    if (shots) {
      await page.screenshot({ path: `${shots}/day-today.png`, fullPage: true });
      // The schedule box scrolls: show all of it for a look at the rows.
      const box = await page.locator("#sv-wk").evaluate((el) => ({ client: el.clientHeight, scroll: el.scrollHeight }));
      console.log("schedule box (day view)", JSON.stringify(box));
      await page.locator("#sv-wk").evaluate((el) => { (el as HTMLElement).style.flex = "0 0 auto"; (el as HTMLElement).style.height = "1150px"; });
      await page.screenshot({ path: `${shots}/day-expanded.png`, fullPage: true });
      await page.locator("#sv-wk").evaluate((el) => { (el as HTMLElement).style.flex = ""; (el as HTMLElement).style.height = ""; });
    }

    const { sunday, today } = zoneDays();
    const sundayBtn = page.getByRole("button", { name: /Show this day/ }).first();
    if (sunday !== today) {
      await sundayBtn.click();
      await expect(main.getByText("Zeta Sunday Visit").first()).toBeVisible();
      await expect(main.getByText("Zeta Install Crew")).toHaveCount(0);
      if (shots) await page.screenshot({ path: `${shots}/day-sunday.png`, fullPage: true });
    }
    await page.getByRole("button", { name: "Week", exact: true }).click();
    await expect(main.getByText("Zeta Saturday Delivery").first()).toBeVisible();
    await page.getByRole("button", { name: /Show this day/ }).last().click();
    await expect(page.getByRole("button", { name: /Show this day/ }).last()).toHaveAttribute("aria-pressed", "true");
    await expect(main.getByText("Zeta Saturday Delivery").first()).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/week-picked.png`, fullPage: true });
  } finally {
    await ctx.close();
  }
});
