import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { expect, type Locator, type Page, test } from "@playwright/test";

// A38: /l is now the Customer-Link board (app/pages/customer-link/): the old page's logo and its 2 px outline colour are the old design's and are no longer asserted; the consent is the board's "I agree" button.
// Design draft 1 (Cream), stage 6: the customer document page /l (template 23). The link API is mocked, as in
// t13-review-link.spec.ts, so every state can be reached. At 1440 x 900, 390 x 844 and 320 x 568: no sideways scroll,
// every control 48 x 48 or larger, text contrast, the 2 px focus outline, and the rule checks (no shell, the banner,
// consent before the typed name, no internal words, the token leaves the address bar). With DESIGN_SHOTS_DIR set,
// each state is saved as a full-page screenshot. Synthetic data only.

const SHOTS = process.env.DESIGN_SHOTS_DIR ?? "";
const TOKEN = "CREAMTOKEN_aaaaaaaaaaaaaaaaaaaa1111";
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
  { width: 320, height: 568 },
];
const SHA = "0123456789abcdef".repeat(4);

type Kind = { kind: string; title: string };

function linkData(purpose: "review_and_sign" | "documents", consented: boolean, signed: boolean, files: Kind[]) {
  return {
    purpose,
    simulated: true,
    contractor: { legalName: "Synthetic Roofing LLC", address: "200 Example St, Sioux Falls, SD 57104", cityLicenseNo: "not set", exciseLicenseNo: "not set" },
    property: "123 Example Ave, Sioux Falls",
    files: files.map((f, i) => ({ ...f, sha256: i === 0 ? SHA : String(i).repeat(64) })),
    expires: { day: "2026-12-01", text: "This link works until the end of 2026-12-01" },
    consented,
    wording: "pending counsel",
    signed: signed ? { typedName: "Pat Example", at: "2026-11-08 10:00", simulated: true } : null,
  };
}

async function mock(page: Page, opts: { purpose?: "review_and_sign" | "documents"; files?: Kind[]; fail?: { status: number; error: string } } = {}) {
  const urls: string[] = [];
  const s = { consented: false, signed: false };
  const files = opts.files ?? [{ kind: "contract", title: "Roof replacement agreement" }, { kind: "notice", title: "Notice of cancellation" }];
  await page.route("**/api/public/link**", async (route) => {
    const req = route.request();
    urls.push(req.url());
    const path = new URL(req.url()).pathname.replace("/api/public/link", "");
    const json = (data: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", headers: { "cache-control": "no-store" }, body: JSON.stringify(data) });
    if (opts.fail) return json({ error: opts.fail.error }, opts.fail.status);
    if (req.method() === "GET") return json(linkData(opts.purpose ?? "review_and_sign", s.consented, s.signed, files));
    if (path === "/consent") {
      s.consented = true;
      return json({ ok: true });
    }
    if (path === "/sign") {
      s.signed = true;
      return json({ ok: true, message: "Recorded as a simulated signature. It does not sign the agreement." });
    }
    return json({ error: "link_unavailable" }, 404);
  });
  return urls;
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: process.env.DESIGN_SHOTS_FULL !== "0" });
}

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
      if (r.width < 47.5 || r.height < 47.5) small.push(`${el.tagName} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 30)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    const width = document.documentElement.clientWidth;
    const wide = [...document.querySelectorAll("body *")]
      .filter((el) => el.getBoundingClientRect().right > width + 0.5 && el.checkVisibility())
      .slice(0, 5)
      .map((el) => `${el.tagName.toLowerCase()}.${String(el.className)} right ${Math.round(el.getBoundingClientRect().right)}`);
    return { scrollWidth: document.documentElement.scrollWidth, clientWidth: width, controls, small, wide };
  });
}

/** Contrast of every visible text node against the first opaque background above it. */
async function contrast(page: Page) {
  return page.evaluate(() => {
    const parse = (c: string) => {
      const m = /rgba?\(([^)]+)\)/.exec(c);
      if (!m) return null;
      const [r, g, b, a] = m[1]!.split(/[ ,/]+/).filter(Boolean).map(Number);
      return { r: r!, g: g!, b: b!, a: a ?? 1 };
    };
    const lum = ({ r, g, b }: { r: number; g: number; b: number }) => {
      const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const bgOf = (el: Element | null) => {
      for (let e = el; e; e = e.parentElement) {
        const c = parse(getComputedStyle(e).backgroundColor);
        if (c && c.a > 0.9) return c;
      }
      return { r: 255, g: 255, b: 255, a: 1 };
    };
    const bad: string[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const t = n.textContent?.trim();
      const el = n.parentElement;
      if (!t || !el || !el.checkVisibility()) continue;
      const cs = getComputedStyle(el);
      const fg = parse(cs.color)!;
      const bg = bgOf(el);
      const l1 = lum(fg);
      const l2 = lum(bg);
      const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      const size = parseFloat(cs.fontSize);
      const large = size >= 24 || (size >= 18.66 && Number(cs.fontWeight) >= 700);
      const need = large ? 3 : 4.5;
      if (ratio < need) bad.push(`"${t.slice(0, 30)}" ${ratio.toFixed(2)} < ${need}`);
    }
    return bad;
  });
}

async function measure(page: Page, name: string, width: number) {
  const m = await layout(page);
  expect(m.scrollWidth, `${name} at ${width} px scrolls sideways: ${m.wide.join("; ")}`).toBeLessThanOrEqual(m.clientWidth);
  expect(m.small, `${name} at ${width} px: controls under 48 px`).toEqual([]);
  expect(await contrast(page), `${name} at ${width} px: contrast`).toEqual([]);
  await shot(page, `6-link-${name}-${width}`);
}

/** The board's focus rule: `.sv-f:focus-visible{outline:2px solid var(--ink)}` (app/styles/shell.css), --ink being #0F1B2A. */
const BOARD_OUTLINE = "solid 2px rgb(15, 27, 42)";

/** Presses Tab until the control holds keyboard focus, then reads the outline the board draws on it. */
async function outlineAfterTab(page: Page, control: Locator) {
  for (let i = 0; i < 40; i += 1) {
    await page.keyboard.press("Tab");
    if (await control.evaluate((el) => el === document.activeElement)) {
      return control.evaluate((el) => {
        const cs = getComputedStyle(el);
        return `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor}`;
      });
    }
  }
  return "never focused by Tab";
}

async function rules(page: Page) {
  await expect(page.locator("#sidebar")).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
  await expect(page.getByText("+ Project")).toHaveCount(0);
  const text = await page.locator("body").innerText();
  expect(text).not.toMatch(/LAB-|PRC-|MNY-|CLK-|internal|cost/i);
}

test("the link page holds at every width in every state", async ({ browser }) => {
  for (const viewport of VIEWPORTS) {
    const ctx = await browser.newContext({ viewport, baseURL: test.info().project.use.baseURL });
    try {
      // review and sign: before consent
      let page = await ctx.newPage();
      const urls = await mock(page);
      const requests: string[] = [];
      page.on("request", (r) => requests.push(r.url()));
      await page.goto(`/l#t=${TOKEN}`);
      await expect(page.getByRole("button", { name: "I agree" })).toBeVisible();
      await expect(page.getByTestId("simulated-banner")).toContainText("SIMULATED SIGNING: this page does not sign anything.");
      await expect(page.getByRole("form", { name: "Type your name" })).toHaveCount(0);
      await rules(page);
      expect(page.url().endsWith("/l")).toBe(true);
      expect(await page.evaluate(() => location.hash)).toBe("");
      expect([...urls, ...requests].filter((u) => u.includes("CREAMTOKEN"))).toEqual([]);
      await measure(page, "before-consent", viewport.width);

      // the board's focus outline on "I agree", reached by keyboard
      expect(await outlineAfterTab(page, page.getByRole("button", { name: "I agree" }))).toBe(BOARD_OUTLINE);

      // after consent
      await page.getByRole("button", { name: "I agree" }).click();
      await expect(page.getByRole("form", { name: "Type your name" })).toBeVisible();
      // and on a View button, reached by keyboard
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      expect(await outlineAfterTab(page, page.getByRole("button", { name: /^View / }).first())).toBe(BOARD_OUTLINE);
      await rules(page);
      await measure(page, "typed-name", viewport.width);
      await page.getByLabel("Your full name").focus();
      expect(await page.evaluate(() => getComputedStyle(document.activeElement!).outlineWidth)).toBe("2px");

      // after the simulated signature
      await page.getByLabel("Your full name").fill("Pat Example");
      await page.getByRole("button", { name: "Record my typed name" }).click();
      await expect(page.getByTestId("signed-note")).toContainText("It does not sign the agreement.");
      await rules(page);
      await measure(page, "signed", viewport.width);

      // an executed copy
      page = await ctx.newPage();
      await mock(page, { purpose: "documents", files: [{ kind: "contract", title: "Signed agreement" }, { kind: "execution_record", title: "Execution record" }] });
      await page.goto(`/l#t=${TOKEN}`);
      await expect(page.getByRole("heading", { name: "Your signed agreement" })).toBeVisible();
      await rules(page);
      await measure(page, "executed", viewport.width);

      // an expired link and a link without a token
      page = await ctx.newPage();
      await mock(page, { fail: { status: 410, error: "link_expired" } });
      await page.goto(`/l#t=${TOKEN}`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("This link has expired.");
      await expect(page.locator(".pg-lead")).toHaveText("Ask your contractor for a new one.");
      await measure(page, "expired", viewport.width);
      page = await ctx.newPage();
      await page.goto("/l");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("This page opens from the link in your contractor's message.");
      await measure(page, "no-token", viewport.width);
    } finally {
      await ctx.close();
    }
  }
});
