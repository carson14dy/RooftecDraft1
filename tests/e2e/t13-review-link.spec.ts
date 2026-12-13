import { expect, type Page, test } from "@playwright/test";

// A38: the page is the Customer-Link board (app/pages/customer-link/): the consent is the board's "I agree" button, a document row shows its fingerprint as the short line and opens with its View button.
// T13 review F14, F28 and the client half of F46, on the real built page with the link API mocked. A second link opened
// in the same tab replaces the first (token out of the address bar and history, nothing of link 1 left to sign with); an
// executed copy's documents link says "keep it", a quote's says "print, sign and return"; no token is ever in a request URL.

const T1 = "TOKENONE_aaaaaaaaaaaaaaaaaaaa1111";
const T2 = "TOKENTWO_bbbbbbbbbbbbbbbbbbbb2222";
const SHA = { [T1]: "a".repeat(64), [T2]: "b".repeat(64) } as Record<string, string>;
const NAME = { [T1]: "LINK-ONE", [T2]: "LINK-TWO" } as Record<string, string>;

interface Logged {
  url: string;
  method: string;
  token: string;
  body: string;
}

type Kind = { kind: string; title: string };

function linkData(token: string, state: { consented: boolean; signed: boolean }, purpose: "review_and_sign" | "documents", files?: Kind[]) {
  const sha = SHA[token] ?? "c".repeat(64);
  const list = files ?? [{ kind: "contract", title: "Roof replacement agreement" }];
  return {
    purpose,
    simulated: true,
    contractor: { legalName: "Synthetic Roofing LLC", address: "200 Example St", cityLicenseNo: "not set", exciseLicenseNo: "not set" },
    property: NAME[token] ?? "LINK-X",
    files: list.map((f, i) => ({ ...f, sha256: i === 0 ? sha : (String(i).repeat(64) as string) })),
    expires: { day: "2026-12-01", text: "This link works until the end of 2026-12-01" },
    consented: state.consented,
    wording: "pending counsel",
    signed: state.signed ? { typedName: "x", at: "now", simulated: true } : null,
  };
}

/** Mocks /api/public/link**, answering by the x-rooftec-link header; every request is logged. */
async function mockLinks(page: Page, opts: { purpose?: "review_and_sign" | "documents"; files?: Kind[] } = {}) {
  const log: Logged[] = [];
  const state: Record<string, { consented: boolean; signed: boolean }> = {};
  await page.route("**/api/public/link**", async (route) => {
    const req = route.request();
    const token = req.headers()["x-rooftec-link"] ?? "";
    log.push({ url: req.url(), method: req.method(), token, body: req.postData() ?? "" });
    const s = (state[token] ??= { consented: false, signed: false });
    const path = new URL(req.url()).pathname.replace("/api/public/link", "");
    const json = (data: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", headers: { "cache-control": "no-store" }, body: JSON.stringify(data) });
    if (req.method() === "GET" && path.startsWith("/files/")) return route.fulfill({ status: 200, contentType: "application/pdf", body: "%PDF-1.4\n%%EOF\n" });
    if (req.method() === "GET") return json(linkData(token, s, opts.purpose ?? "review_and_sign", opts.files));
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
  return log;
}

async function historyUrls(page: Page): Promise<string[]> {
  const cdp = await page.context().newCDPSession(page);
  const h = (await cdp.send("Page.getNavigationHistory")) as { entries: { url: string }[] };
  await cdp.detach();
  return h.entries.map((e) => e.url);
}

async function secondLinkSwitchesTheView(page: Page, log: Logged[], open: () => Promise<void>) {
  await page.goto(`/l#t=${T1}`);
  await expect(page.getByText("LINK-ONE")).toBeVisible();
  await page.getByRole("button", { name: "I agree" }).click();
  await expect(page.getByLabel("Your full name")).toBeVisible();
  await open();
  await expect(page.getByText("LINK-TWO")).toBeVisible();
  await expect(page.getByText("LINK-ONE")).toHaveCount(0);
  // Link 2 starts over: its own consent step shows again, and the typed-name form is gone until it is consented.
  await expect(page.getByRole("button", { name: "I agree" })).toBeVisible();
  await expect(page.getByLabel("Your full name")).toHaveCount(0);
  await expect(page.locator(".pg-row", { hasText: "Roof replacement agreement" })).toContainText("Fingerprint bbbb…bbbb");
  expect(page.url().endsWith("/l")).toBe(true);
  expect(await page.evaluate(() => location.hash)).toBe("");
  expect((await historyUrls(page)).filter((u) => u.includes("TOKEN"))).toEqual([]);
  const mark = log.length;
  await page.getByRole("button", { name: "I agree" }).click();
  await page.getByLabel("Your full name").fill("Second Person");
  await page.getByRole("button", { name: "Record my typed name" }).click();
  await expect(page.getByTestId("signed-note")).toBeVisible();
  const sign = log.find((r) => r.method === "POST" && r.url.endsWith("/sign"))!;
  expect(sign.token).toBe(T2);
  const body = JSON.parse(sign.body) as { typedName: string; shownDocumentSha256: string };
  expect(body.typedName).toBe("Second Person");
  expect(body.shownDocumentSha256).toBe("b".repeat(64));
  // Nothing sent for link 2's consent or signature carries link 1's token; no request URL has a token.
  expect(log.slice(mark).filter((r) => r.token === T1)).toEqual([]);
  expect(log.filter((r) => /TOKEN|#t=|[?&]t=/.test(r.url))).toEqual([]);
  expect(log.filter((r) => r.token === T1 && r.method === "POST" && r.url.endsWith("/sign"))).toEqual([]);
}

test("a second link opened in the same tab (location.href) replaces the first: no token in the bar or history", async ({ page }) => {
  const log = await mockLinks(page);
  await secondLinkSwitchesTheView(page, log, async () => {
    await page.evaluate((t) => {
      location.href = `/l#t=${t}`;
    }, T2);
  });
});

test("a second link opened by an anchor click in the same tab replaces the first", async ({ page }) => {
  const log = await mockLinks(page);
  await secondLinkSwitchesTheView(page, log, async () => {
    await page.evaluate((t) => {
      const a = document.createElement("a");
      a.href = `/l#t=${t}`;
      a.id = "second-link";
      a.textContent = "second";
      document.body.append(a);
    }, T2);
    await page.locator("#second-link").click();
  });
});

test("a response for link 1 that arrives after link 2 opened is dropped", async ({ page }) => {
  const log: Logged[] = [];
  await page.route("**/api/public/link**", async (route) => {
    const req = route.request();
    const token = req.headers()["x-rooftec-link"] ?? "";
    log.push({ url: req.url(), method: req.method(), token, body: "" });
    if (token === T1) await new Promise((r) => setTimeout(r, 1200));
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(linkData(token, { consented: false, signed: false }, "review_and_sign")) });
  });
  await page.goto(`/l#t=${T1}`);
  await expect.poll(() => log.length).toBe(1);
  await page.evaluate((t) => {
    location.href = `/l#t=${t}`;
  }, T2);
  await expect(page.getByText("LINK-TWO")).toBeVisible();
  await page.waitForTimeout(1600);
  await expect(page.getByText("LINK-TWO")).toBeVisible();
  await expect(page.getByText("LINK-ONE")).toHaveCount(0);
});

test("an executed copy's documents link says it is for keeping; a quote's says print, sign and return", async ({ page }) => {
  await mockLinks(page, {
    purpose: "documents",
    files: [
      { kind: "contract", title: "Roof replacement agreement" },
      { kind: "notice", title: "Notice of cancellation (two copies)" },
      { kind: "execution_record", title: "Execution record" },
    ],
  });
  const popups: string[] = [];
  page.on("popup", (p) => void popups.push(p.url()));
  await page.goto(`/l#t=${T1}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your signed agreement");
  await expect(page.getByText("Your copy of the signed agreement. Keep it for your records - pending counsel.")).toBeVisible();
  await expect(page.locator("main")).not.toContainText("Print, sign and return");
  // View stays enabled without consent (a documents link asks for none).
  const view = page.locator(".pg-row", { hasText: "Roof replacement agreement" }).getByRole("button", { name: /^View/ });
  await expect(view).toBeEnabled();
  await expect(view).not.toHaveAttribute("aria-disabled", "true");
  const [file] = await Promise.all([page.waitForResponse((r) => r.url().includes("/api/public/link/files/")), view.click()]);
  expect(file.status()).toBe(200);
  expect(file.url()).not.toContain("TOKEN");
});

test("a quote's documents link keeps the print, sign and return line", async ({ page }) => {
  await mockLinks(page, { purpose: "documents", files: [{ kind: "customer_quote", title: "Your quote" }] });
  await page.goto(`/l#t=${T1}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your quote");
  await expect(page.getByText("Print, sign and return as your contractor asks - pending counsel.")).toBeVisible();
  await expect(page.locator("main")).not.toContainText("Your copy of the signed agreement");
  const view = page.locator(".pg-row", { hasText: "Your quote" }).getByRole("button", { name: /^View/ });
  await expect(view).toBeEnabled();
  await expect(view).not.toHaveAttribute("aria-disabled", "true");
});
