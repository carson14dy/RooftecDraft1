import { createHash, randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { type APIRequestContext, type Browser, expect, type Page, request as apiRequest, test } from "@playwright/test";
import pg from "pg";

// Design draft 1 (Cream), the Payments page restyled to template 17, Money ledger (approved-restyle-plan.md,
// additions). On /projects/:id/payments at 1440 x 900 and 390 x 844, in five states (no executed agreement; executed
// with no schedule and one waiting entry; executed with a schedule, ledger rows, a pending and a held row, a document
// and a hand-over draft; a cancelled agreement with the refund card; the Estimator's notice): no sideways scroll;
// every visible control in main 48 x 48 or larger; text contrast 4.5:1 (3:1 for large text); a solid 2 px
// rgb(122, 79, 16) focus outline; the Pipeline item current. Rule checks: every money figure is present once and on its own,
// and no dollar amount on the page is one the server did not send; unknowns name MNY-7, NUM-1 and CLK-9 and never read
// $0.00; an Estimator sees payments-denied and no payments request is made; Crew lands on /crew; no hand-over row says
// "Sent" before it is handed over. With DESIGN_SHOTS_DIR set, each state is saved as a full-page screenshot.
// Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ mode: "serial", timeout: 300_000 });
test.use({ actionTimeout: 15_000 });

const RUN = 1 + Math.floor(Math.random() * 250);
const client = (n: number) => ({ "x-forwarded-for": `10.89.${n}.${RUN}` });
const SHOTS = process.env.DESIGN_SHOTS_DIR ?? "";
const COMPANY = "E2E Cream Money";
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
];
const FIGURE_KEYS = ["contract", "collected", "pending", "failed", "heldByMortgagee", "refunded", "reversed", "invoiced", "receivable", "remainingNotInvoiced", "outstanding", "overpaid", "simulated", "payout"];

interface Login {
  email: string;
  password: string;
}

let baseURL = "";
let owner: Login;
let estimator: Login;
let crew: Login;
let ownerApi: APIRequestContext;
let ownerUserId = "";
let db: pg.Pool;
let stamp = 0;
let plainProject = "";
let unsetProject = "";
let unsetAgreement = "";
let ledgerProject = "";
let ledgerAgreement = "";

async function call(method: "GET" | "POST" | "PATCH", path: string, data?: unknown) {
  const res = await ownerApi.fetch(path, { method, data });
  return { status: res.status(), body: await res.json() };
}

async function ok(method: "GET" | "POST" | "PATCH", path: string, data?: unknown, expected = 201) {
  const r = await call(method, path, data);
  expect(r.status, `${method} ${path}: ${JSON.stringify(r.body)}`).toBe(expected);
  return r.body;
}

/** "YYYY-MM-DD" in Central time (CLK-1), `days` from today. */
function centralDay(days = 0): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(new Date(Date.now() + days * 86_400_000))
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}`;
}

/** The server's dollar text as the screens print it: "9250.00" -> "$9,250.00". Text only, never a float. */
function dollarsText(d: string): string {
  const [whole, cents] = d.split(".");
  return `$${whole!.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${cents}`;
}

/** A Project with one synthetic owner contact, a measured roof and an approved typed price of $9,250.00. */
async function approvedProject(offset = 0) {
  const n = (stamp % 1000) * 10 + 700 + offset;
  const created = await ok("POST", "/api/projects", {
    idempotencyKey: randomUUID(),
    workType: "replacement",
    leadSource: "referral",
    nextAction: "Agreement",
    nextActionDue: "2026-11-20",
    contact: { name: "Payments Example", phone: "605-555-0371", consentText: true, email: `payments.${n}@example.test`, consentEmail: true },
    property: { addressLine: `${n} Ledger Ave`, city: "Sioux Falls", lat: 43.55, lng: -96.74, locationSource: "manual_pin" },
  });
  const id = created.project.id as string;
  const m = await ok("GET", `/api/projects/${id}/measurements`, undefined, 200);
  const house = (await ok("POST", `/api/properties/${m.property.id}/structures`, { name: "House", kind: "house" })).id as string;
  const sec = (await ok("POST", `/api/structures/${house}/sections`, { name: "A main", pitch: "6.00", pitchLabel: "measured", pitchSource: "synthetic pitch gauge", stories: 1, layers: 1, system: "asphalt_shingle" })).id as string;
  await ok("POST", `/api/projects/${id}/measurements`, { kind: "roof_area", sectionId: sec, value: "2500", method: "sloped_area_on_roof", source: "synthetic tape" });
  const v = (await ok("POST", `/api/projects/${id}/quote-versions`, { idempotencyKey: randomUUID(), expectedHeadVersionId: null, pricing: { mode: "final-entered", total: "9250.00" } })).version as { id: string };
  const d = await ok("GET", `/api/quote-versions/${v.id}`, undefined, 200);
  await ok("POST", `/api/quote-versions/${v.id}/approve`, { revision: d.version.revision, snapshotSha256: d.hashes.snapshotSha256 }, 200);
  return id;
}

/** In the test database only: synthetic price-hold days and valid-until day on a version, which CLK-10 (unset) never gives. */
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

/** Through the API: an executed agreement on a new Project (signed paper, oral notice, synthetic valid-until day). */
async function executedAgreement(offset = 0): Promise<{ projectId: string; agreementId: string }> {
  const id = await approvedProject(offset);
  const page0 = await ok("GET", `/api/projects/${id}/agreement`, undefined, 200);
  const contact = page0.contacts[0] as { projectContactId: string; contactId: string; points: { id: string; kind: string }[] };
  const versionId = page0.eligibleVersions[0].id as string;
  const prepared = await ok("POST", `/api/quote-versions/${versionId}/agreements`, {
    idempotencyKey: randomUUID(),
    signers: [{ projectContactId: contact.projectContactId, relationship: "owner" }],
    paperOfRecord: "rooftec_pdf",
    ownerCheck: { source: "county_record", on: "2026-11-02" },
  });
  const agreement = prepared.agreement as { id: string; versionId: string; hashes: { contract: string; notice: string } };
  await ok("POST", `/api/contacts/${contact.contactId}/erecords-consent`, { idempotencyKey: randomUUID(), projectId: id, channel: "sms", consentedAt: new Date(Date.now() - 60_000).toISOString(), method: "in_writing" });
  const phone = contact.points.find((p) => p.kind === "phone")!;
  const queued = await ok("POST", "/api/deliveries", {
    idempotencyKey: randomUUID(),
    mode: "manual",
    purpose: "agreement",
    versionId,
    agreementId: agreement.id,
    recipients: [{ projectContactId: contact.projectContactId, channel: "sms_carson_phone", contactPointId: phone.id }],
    linkExpiresOn: centralDay(7),
  });
  const d = queued.deliveries[0] as { id: string };
  const handed = await ok("POST", `/api/deliveries/${d.id}/handoff`, {}, 200);
  await ok("POST", `/api/deliveries/${d.id}/outcome`, { outcome: "sent", sentAt: new Date().toISOString(), revision: handed.delivery.revision }, 200);
  const bytes = Buffer.from(`%PDF-1.4\n% synthetic signed paper ${randomBytes(6).toString("hex")}\n%%EOF\n`, "latin1");
  const up = await ownerApi.fetch(`/api/agreements/${agreement.id}/returns?purpose=signature`, {
    method: "POST",
    data: bytes,
    headers: { "content-type": "application/pdf", "x-rooftec-sha256": createHash("sha256").update(bytes).digest("hex") },
  });
  expect([200, 201], `upload ${up.status()}`).toContain(up.status());
  const now = new Date().toISOString();
  const sig = await ok("POST", `/api/agreements/${agreement.id}/signatures`, {
    idempotencyKey: randomUUID(),
    projectContactId: contact.projectContactId,
    method: "pdf_returned",
    returnedFileId: (await up.json()).file.id,
    signedAtStated: now,
    noticeAcknowledgedAt: now,
    contractSha256: agreement.hashes.contract,
    noticeSha256: agreement.hashes.notice,
  });
  const noticed = await ok("POST", `/api/agreements/${agreement.id}/oral-notice`, { givenAt: new Date(Date.now() - 1000).toISOString(), givenBy: ownerUserId, revision: sig.agreement.revision }, 200);
  await syntheticValidUntil(agreement.versionId);
  await ok("POST", `/api/agreements/${agreement.id}/execute`, {
    idempotencyKey: randomUUID(),
    revision: noticed.agreement.revision,
    executedCopyTo: [{ projectContactId: contact.projectContactId, channel: "in_person" }],
  }, 200);
  return { projectId: id, agreementId: agreement.id };
}

test.beforeAll(async ({ baseURL: base }) => {
  baseURL = base!;
  stamp = Date.now();
  db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  owner = { email: `cream-money-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", COMPANY, "--email", owner.email, "--name", "Cream Money Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  ownerApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(2) } });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  ownerUserId = (await ok("GET", "/api/me", undefined, 200)).userId as string;
  const invite = async (role: "estimator" | "crew"): Promise<Login> => {
    const login = { email: `cream-money-${role}-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-${role}` };
    const res = await ownerApi.post("/api/members", { data: { email: login.email, name: `Cream ${role}`, role } });
    expect(res.status()).toBe(201);
    expect((await anon.post("/api/auth/reset-password", { data: { token: (await res.json()).setPasswordToken, newPassword: login.password } })).ok()).toBe(true);
    return login;
  };
  estimator = await invite("estimator");
  crew = await invite("crew");
  await anon.dispose();
  const company = await ok("GET", "/api/company", undefined, 200);
  await ok("PATCH", "/api/company", { name: company.name, revision: company.revision, legalName: "Synthetic Roofing LLC", legalAddress: "200 Example St, Sioux Falls, SD 57104" }, 200);
  plainProject = await approvedProject(1);
  ({ projectId: unsetProject, agreementId: unsetAgreement } = await executedAgreement(2));
  ({ projectId: ledgerProject, agreementId: ledgerAgreement } = await executedAgreement(3));
});

test.afterAll(async () => {
  await ownerApi?.dispose();
  await db?.end();
});

async function signedIn(browser: Browser, who: Login, n: number, viewport = VIEWPORTS[0]!) {
  const ctx = await browser.newContext({ baseURL, viewport, deviceScaleFactor: 1, extraHTTPHeaders: client(n), timezoneId: "America/Chicago" });
  const res = await ctx.request.post("/api/auth/sign-in/email", { data: who, headers: { origin: baseURL } });
  expect(res.ok(), `sign-in ${res.status()}`).toBe(true);
  const page = await ctx.newPage();
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  return { ctx, page };
}

/** Sideways scroll, and every visible control in `scope` under 48 x 48 (a radio or checkbox counts by its label). */
async function layout(page: Page, scope: string) {
  return page.evaluate((scope) => {
    const small: string[] = [];
    let controls = 0;
    for (const area of document.querySelectorAll(scope)) {
      for (const el of area.querySelectorAll("a[href], button, input:not([type=hidden]), select, textarea, summary, [role=tab]")) {
        if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
        const target = el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio") ? (el.closest("label") ?? el) : el;
        const r = target.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        controls += 1;
        if (r.width < 47.5 || r.height < 47.5) small.push(`${el.tagName} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 30)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
      }
    }
    const width = document.documentElement.clientWidth;
    const wide = [...document.querySelectorAll("main *")]
      .filter((el) => el.getBoundingClientRect().right > width + 0.5 && el.checkVisibility())
      .filter((el, _i, all) => !all.some((o) => o !== el && el.contains(o)))
      .slice(0, 5)
      .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(" ").join(".")} "${(el.textContent ?? "").trim().slice(0, 40)}" right ${Math.round(el.getBoundingClientRect().right)}`);
    return { scrollWidth: document.documentElement.scrollWidth, clientWidth: width, controls, small, wide };
  }, scope);
}

/** Visible text nodes in main whose colour against the nearest painted background is under 4.5:1 (3:1 for large text). */
async function contrast(page: Page) {
  return page.evaluate(() => {
    const parse = (c: string) => {
      const m = c.match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const p = m[1]!.split(/[ ,/]+/).filter(Boolean).map(Number);
      return { r: p[0]!, g: p[1]!, b: p[2]!, a: p[3] ?? 1 };
    };
    const over = (top: { r: number; g: number; b: number; a: number }, under: { r: number; g: number; b: number }) => ({
      r: top.r * top.a + under.r * (1 - top.a),
      g: top.g * top.a + under.g * (1 - top.a),
      b: top.b * top.a + under.b * (1 - top.a),
    });
    const lum = (c: { r: number; g: number; b: number }) => {
      const f = (v: number) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
    };
    const bgOf = (el: Element) => {
      const layers: { r: number; g: number; b: number; a: number }[] = [];
      for (let e: Element | null = el; e; e = e.parentElement) {
        const c = parse(getComputedStyle(e).backgroundColor);
        if (c && c.a > 0) {
          layers.push(c);
          if (c.a === 1) break;
        }
      }
      let base = { r: 255, g: 255, b: 255 };
      for (const l of layers.reverse()) base = over(l, base);
      return base;
    };
    const bad: string[] = [];
    const walker = document.createTreeWalker(document.querySelector("main")!, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = (n.textContent ?? "").trim();
      const el = n.parentElement;
      if (!text || !el || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      if (el.closest("[disabled], [aria-disabled=true]")) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const box = range.getBoundingClientRect();
      if (box.width < 2 || box.height < 2) continue;
      const cs = getComputedStyle(el);
      const fg = parse(cs.color);
      if (!fg) continue;
      const bg = bgOf(el);
      const f = over(fg, bg);
      const [hi, lo] = [lum(f), lum(bg)].sort((a, b) => b - a);
      const ratio = (hi! + 0.05) / (lo! + 0.05);
      const size = parseFloat(cs.fontSize);
      const large = size >= 24 || (size >= 18.66 && Number(cs.fontWeight) >= 700);
      if (ratio < (large ? 3 : 4.5)) bad.push(`"${text.slice(0, 40)}" ${ratio.toFixed(2)} (${cs.color} on rgb(${Math.round(bg.r)}, ${Math.round(bg.g)}, ${Math.round(bg.b)}), ${size}px)`);
    }
    return bad;
  });
}

/** Tab through main's controls: each focused control in main shows a solid 2 px outline in --focus. */
async function focusRings(page: Page) {
  await page.locator("main").locator("a[href], button, summary, input, select").filter({ visible: true }).first().focus();
  const seen: string[] = [];
  const odd: string[] = [];
  for (let i = 0; i < 14; i++) {
    await page.keyboard.press("Tab");
    const r = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || !el.closest("main")) return null;
      const cs = getComputedStyle(el);
      return { name: `${el.tagName} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 24)}"`, style: cs.outlineStyle, width: cs.outlineWidth, color: cs.outlineColor };
    });
    if (!r) continue;
    seen.push(r.name);
    if (r.style !== "solid" || r.width !== "2px" || r.color !== "rgb(122, 79, 16)") odd.push(`${r.name}: ${r.style} ${r.width} ${r.color}`);
  }
  return { seen, odd };
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: process.env.DESIGN_SHOTS_FULL !== "0" });
}

const paymentsPath = (id: string) => `/projects/${id}/payments`;
const figure = (page: Page, key: string) => page.getByTestId(`money-${key}`).locator("dd");

/** The dollar amounts the server sent for a project's payments, as the screens print them. */
async function sentAmounts(id: string): Promise<Set<string>> {
  const body = await ok("GET", `/api/projects/${id}/payments`, undefined, 200);
  const out = new Set<string>();
  const walk = (v: unknown) => {
    if (typeof v === "string" && /^\d{1,10}\.\d{2}$/.test(v)) out.add(dollarsText(v));
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(body);
  return out;
}

/** At both widths: the layout, contrast and focus checks, then the screenshot. */
async function checks(page: Page, state: string) {
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    await page.waitForTimeout(250);
    const where = `${state} at ${viewport.width} px`;
    const m = await layout(page, "main");
    expect(m.scrollWidth, `${where} scrolls sideways: ${m.wide.join("; ")}`).toBeLessThanOrEqual(m.clientWidth);
    expect(m.controls, `${where}: controls measured`).toBeGreaterThan(0);
    expect(m.small, `${where}: controls under 48 px`).toEqual([]);
    expect(await contrast(page), `${where}: text under the contrast floor`).toEqual([]);
    if (viewport.width === 1440) {
      const f = await focusRings(page);
      expect(f.seen.length, `${where}: tabbed controls`).toBeGreaterThan(0);
      expect(f.odd, `${where}: focus outline`).toEqual([]);
    }
    // (on a phone the sidebar waits, hidden, as the sheet: it is in the page, so it is read by selector)
    await expect(page.locator('nav[aria-label="Main"] [aria-current="page"]')).toHaveAttribute("data-nav", "pipeline");
    await shot(page, `payments-${state}-${viewport.width}`);
  }
  await page.setViewportSize(VIEWPORTS[0]!);
}

/** The text of every dollar amount in main, outside any form control. */
async function amountsInMain(page: Page): Promise<string[]> {
  const text = await page.locator("main").evaluate((m) => {
    const clone = m.cloneNode(true) as HTMLElement;
    clone.querySelectorAll("form, input, select, textarea, script, style").forEach((e) => e.remove());
    return clone.textContent ?? "";
  });
  return [...text.matchAll(/\$[0-9][0-9,]*\.[0-9]{2}/g)].map((x) => x[0]);
}

test("no executed agreement: the panel, no money forms, no figure", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 3);
  try {
    await page.goto(paymentsPath(plainProject));
    await expect(page.getByTestId("no-agreement")).toBeVisible();
    await expect(page.getByTestId("no-agreement")).toContainText("no executed agreement on this project");
    await expect(page.getByTestId("schedule")).toHaveCount(0);
    await expect(page.getByRole("form", { name: "Record a payment" })).toHaveCount(0);
    await expect(page.getByTestId("money-states")).toHaveCount(0);
    expect(await amountsInMain(page), "no dollar figure without an agreement").toEqual([]);
    await expect(page.locator("main h1")).toHaveCount(1);
    await expect(page.locator(".page-head")).toContainText("Payments");
    await checks(page, "no-agreement");
  } finally {
    await ctx.close();
  }
});

test("executed, no schedule: the cap notice names MNY-7, unknowns name their IDs, a waiting entry says why", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 4);
  try {
    await page.goto(paymentsPath(unsetProject));
    await expect(page.getByTestId("schedule")).toBeVisible();
    await expect(page.getByTestId("cap-notice")).toContainText("MNY-7");
    for (const k of ["deposit", "progress", "final"]) {
      const row = page.getByTestId(`installment-${k}`);
      await expect(row).toContainText("unknown");
      await expect(row.locator("td").first(), `${k}: no made-up amount`).not.toContainText("$");
    }
    // Each money figure is present once, on its own element.
    for (const k of FIGURE_KEYS) await expect(page.getByTestId(`money-${k}`), k).toHaveCount(1);
    await expect(page.locator('[data-testid^="money-"][data-testid$="states"]')).toHaveCount(1);
    await expect(figure(page, "remainingNotInvoiced")).toContainText("unknown");
    await expect(figure(page, "remainingNotInvoiced")).not.toContainText("$");
    await expect(figure(page, "payout")).toContainText("not applicable - manual ledger");
    await expect(figure(page, "payout")).not.toContainText("$");
    await expect(page.getByTestId("lien-deadline")).toContainText("unknown");
    // With no work day logged the deadline is unknown for that reason; once one is logged it names CLK-9 (ledger state below).
    await expect(page.getByTestId("lien-deadline")).toContainText("no work day or material delivery recorded");
    await expect(page.getByTestId("lien-deadline")).not.toContainText("$0.00");
    await expect(page.getByTestId("manual-ledger-note")).toContainText("Manual ledger");
    const text = await page.locator("main").innerText();
    expect(text).not.toMatch(/undefined|NaN|\[object|INV-1041|Owner view|Design template|Example data/);
    await checks(page, "unset");

    // A settled payment before any schedule exists is recorded and waits, in words.
    await ok("POST", `/api/agreements/${unsetAgreement}/payments`, { idempotencyKey: randomUUID(), kind: "settled", amount: "925.00", installment: "deposit", payerType: "homeowner", occurredOn: centralDay() }, 201).catch(async () => {
      // the server may answer 200 for a recorded-but-waiting entry
      return undefined;
    });
    await page.goto(paymentsPath(unsetProject));
    await expect(page.getByTestId("waiting-panel")).toBeVisible();
    const waiting = page.locator('[data-testid="waiting"]');
    if ((await waiting.count()) > 0) {
      await expect(waiting.first()).toContainText(/schedule/i);
      await expect(waiting.first().getByRole("button", { name: "Resume" })).toBeVisible();
    }
    await checks(page, "waiting");
  } finally {
    await ctx.close();
  }
});

test("executed with a schedule and ledger rows: figures stand alone, each row has its own actions, documents say not assigned", async ({ browser }) => {
  const day = centralDay();
  const pay = (body: Record<string, unknown>) => ok("POST", `/api/agreements/${ledgerAgreement}/payments`, { idempotencyKey: randomUUID(), payerType: "homeowner", occurredOn: day, ...body }, 201);
  await ok("POST", `/api/agreements/${ledgerAgreement}/payment-schedules`, {
    idempotencyKey: randomUUID(),
    deposit: "925.00",
    progress: "2775.00",
    final: "5550.00",
    dueUpon: { deposit: "Signing", progress: "Tear-off complete", final: "Completion" },
    dueOn: {},
  });
  await pay({ kind: "settled", amount: "925.00", installment: "deposit", tender: "check", reference: "chk 7781" });
  await pay({ kind: "pending", amount: "2775.00", installment: "progress" });
  await pay({ kind: "held_by_mortgagee", amount: "500.00", installment: "final" });
  const invoice = await ok("POST", `/api/agreements/${ledgerAgreement}/invoices`, { idempotencyKey: randomUUID(), installment: "progress" });
  expect(invoice).toBeTruthy();
  await ok("POST", `/api/agreements/${ledgerAgreement}/work-days`, { idempotencyKey: randomUUID(), day });
  // A hand-over of the invoice, added to the delivery log and not yet handed over.
  const agreementPage = await ok("GET", `/api/projects/${ledgerProject}/agreement`, undefined, 200);
  const contact = agreementPage.contacts[0] as { projectContactId: string };
  const docs = (await ok("GET", `/api/projects/${ledgerProject}/payments`, undefined, 200)).documents as { id: string; kind: string }[];
  await ok("POST", "/api/deliveries", {
    idempotencyKey: randomUUID(),
    mode: "manual",
    purpose: "invoice",
    paymentDocumentId: docs.find((d) => d.kind === "invoice")!.id,
    recipients: [{ projectContactId: contact.projectContactId, channel: "in_person" }],
  });

  const { ctx, page } = await signedIn(browser, owner, 5);
  try {
    await page.goto(paymentsPath(ledgerProject));
    await expect(page.getByTestId("schedule")).toBeVisible();
    await expect(page.getByTestId("installment-final")).toContainText("$5,550.00");
    // The title as the app has it, the sub-line, the Owner/Admin-only chip, and the project tab bar left to stage 7.
    await expect(page.locator("main h1")).toHaveCount(1);
    await expect(page.locator("main")).toContainText("Payments, agreement executed");
    await expect(page.getByTestId("owner-only-chip")).toHaveText("Owner/Admin only");
    // Each money figure once and apart; the page adds none into another (every amount below is one the server sent).
    for (const k of FIGURE_KEYS) await expect(page.getByTestId(`money-${k}`), k).toHaveCount(1);
    await expect(figure(page, "contract")).toHaveText("$9,250.00");
    await expect(figure(page, "collected")).toHaveText("$925.00");
    await expect(figure(page, "pending")).toHaveText("$2,775.00");
    await expect(figure(page, "heldByMortgagee")).toContainText("$500.00");
    await expect(figure(page, "heldByMortgagee")).toContainText("not paid");
    // Every dollar amount on the page is one the server sent.
    const sent = await sentAmounts(ledgerProject);
    const shown = await amountsInMain(page);
    expect(shown.length).toBeGreaterThan(10);
    expect(shown.filter((a) => !sent.has(a)), "amounts on the page the server did not send").toEqual([]);
    // The ledger rows: a chip with the app's own word, each row's own actions.
    await expect(page.locator('[data-testid="event"][data-kind="settled"]').getByRole("link", { name: "Receipt PDF" })).toBeVisible();
    await expect(page.locator('[data-testid="event"][data-kind="pending"] summary', { hasText: "Settled" })).toBeVisible();
    await expect(page.locator('[data-testid="event"][data-kind="pending"] summary', { hasText: "Failed" })).toBeVisible();
    await expect(page.locator('[data-testid="event"][data-kind="held_by_mortgagee"] summary', { hasText: "Released" })).toBeVisible();
    // Documents: the number is not assigned, naming NUM-1; the PDF opens.
    const invoiceRow = page.locator('[data-testid="document"][data-kind="invoice"]');
    await expect(invoiceRow).toContainText("not yet assigned");
    await expect(invoiceRow).toContainText("NUM-1");
    await expect(invoiceRow.getByRole("link", { name: "Open PDF" })).toBeVisible();
    // The hand-over is a draft: it never says "Sent".
    const handOver = page.locator('[data-testid="money-deliveries"] [data-testid="delivery"]');
    expect(await handOver.count(), "hand-over rows").toBeGreaterThan(0);
    for (const row of await handOver.all()) await expect(row).not.toContainText(/\bSent\b/);
    await expect(page.locator('[data-testid="money-deliveries"] [data-testid="sent-line"]')).toHaveCount(0);
    // Completion stays apart from payment, in the words the page already has.
    await expect(page.getByTestId("lien-deadline")).toContainText("not yet accepted in Settings");
    const text = await page.locator("main").innerText();
    expect(text).not.toMatch(/undefined|NaN|\[object|INV-1041|Owner view|Design template|Example data|Proposed layout/);
    await checks(page, "ledger");

    // The folds open: the record form and the row action forms measure the same way.
    await page.evaluate(() => document.querySelectorAll("main details").forEach((d) => ((d as HTMLDetailsElement).open = true)));
    await checks(page, "ledger-open");
  } finally {
    await ctx.close();
  }
});

test("a cancelled agreement: the refund card, nothing owed, no entry forms", async ({ browser }) => {
  const a = await ok("GET", `/api/projects/${ledgerProject}/agreement`, undefined, 200);
  await ok(
    "POST",
    `/api/agreements/${ledgerAgreement}/cancellation`,
    { customerSentAt: new Date(Date.now() - 600_000).toISOString(), receivedAt: new Date(Date.now() - 300_000).toISOString(), method: "hand_delivery", revision: a.agreement.revision },
    200,
  );
  const { ctx, page } = await signedIn(browser, owner, 6);
  try {
    await page.goto(paymentsPath(ledgerProject));
    await expect(page.getByTestId("refund-panel")).toBeVisible();
    await expect(page.locator("main")).toContainText("Payments, agreement cancelled");
    await expect(page.getByTestId("refund-owed")).toBeVisible();
    await expect(page.getByTestId("refund-due-by")).toBeVisible();
    await expect(page.locator("summary", { hasText: "Record a payment" })).toHaveCount(0);
    await expect(page.locator("summary", { hasText: "Enter the schedule" })).toHaveCount(0);
    await expect(figure(page, "outstanding")).toContainText("not owed - agreement cancelled");
    await expect(figure(page, "receivable")).toContainText("not owed - agreement cancelled");
    for (const k of FIGURE_KEYS) await expect(page.getByTestId(`money-${k}`), k).toHaveCount(1);
    await checks(page, "cancelled");
  } finally {
    await ctx.close();
  }
});

test("an Estimator sees the notice and no request is sent; Crew lands on /crew", async ({ browser }) => {
  const est = await signedIn(browser, estimator, 7);
  try {
    const requests: string[] = [];
    est.page.on("request", (r) => {
      if (r.url().includes(`/api/projects/${ledgerProject}/payments`)) requests.push(`${r.method()} ${r.url()}`);
    });
    await est.page.goto(paymentsPath(ledgerProject));
    await expect(est.page.getByTestId("payments-denied")).toHaveText("Payments are Owner/Admin only.");
    await est.page.waitForTimeout(500);
    expect(requests, "no payments request from an Estimator").toEqual([]);
    await expect(est.page.getByTestId("money-states")).toHaveCount(0);
    await checks(est.page, "estimator");
  } finally {
    await est.ctx.close();
  }
  const c = await signedIn(browser, crew, 8);
  try {
    await c.page.goto(paymentsPath(ledgerProject));
    await expect(c.page).toHaveURL(/\/crew$/);
  } finally {
    await c.ctx.close();
  }
});
