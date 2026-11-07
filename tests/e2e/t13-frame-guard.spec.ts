import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { expect, test } from "@playwright/test";

// T13 anti-framing (Carson's teardown notes, 2026-11-07: "another website could embed the signing page and trick a
// customer into clicking 'Sign'. Both competitors block that"). On the real built server: every response, HTML, API and
// static file alike, carries Content-Security-Policy frame-ancestors 'none' and X-Frame-Options DENY, and a page on
// another origin that frames the customer's link page gets nothing of it. Runs with or without DATABASE_URL.

const NO_TOKEN = "This page opens from the link in your contractor's message.";
const PATHS = ["/", "/projects/00000000-0000-4000-8000-000000000000/quote", "/l", "/api/public/link", "/api/public/link/files/" + "0".repeat(64), "/manifest.webmanifest", "/healthz", "/api/no-such-route"];

test.describe("anti-framing (T13)", () => {
  test("/, a quote page, /l, the public link API, a static file and an unknown API path carry frame-ancestors 'none' and X-Frame-Options DENY", async ({ request }) => {
    for (const path of PATHS) {
      const res = await request.get(path, { maxRedirects: 0, headers: path.startsWith("/api/public/link") ? { "x-rooftec-link": "CHECKCHECKCHECKCHECK01" } : {} });
      const h = res.headers();
      expect(h["content-security-policy"], path).toMatch(/(^|;\s*)frame-ancestors 'none'$/);
      expect(h["x-frame-options"], path).toBe("DENY");
    }
    // The public link keeps its own no-referrer, no-store and noindex beside them.
    const link = (await request.get("/api/public/link")).headers();
    expect([link["referrer-policy"], link["cache-control"], link["x-robots-tag"]]).toEqual(["no-referrer", "no-store", "noindex"]);
  });

  test("a page on another origin cannot frame the customer's link page", async ({ page, browser, baseURL }) => {
    // The link page itself, opened directly, shows its no-token sentence: the check below would see it if it rendered.
    const direct = await browser.newPage();
    await direct.goto(`${baseURL}/l`);
    await expect(direct.getByText(NO_TOKEN)).toBeVisible();
    await direct.close();

    // Another origin (another port): one frame of the link page, and one control frame of its own.
    const other: Server = createServer((req, res) => {
      res.setHeader("content-type", "text/html; charset=utf-8");
      if (req.url === "/control") res.end("<!doctype html><title>control</title><p>Control frame renders</p>");
      else
        res.end(
          `<!doctype html><title>Another site</title><h1>Another site</h1>` +
            `<iframe id="control" src="/control" onload="this.dataset.loaded='1'"></iframe>` +
            `<iframe id="target" src="${baseURL}/l" onload="this.dataset.loaded='1'" style="width:800px;height:600px"></iframe>`,
        );
    });
    await new Promise<void>((resolve) => other.listen(0, "127.0.0.1", () => resolve()));
    const origin = `http://127.0.0.1:${(other.address() as AddressInfo).port}`;
    const refused: string[] = [];
    page.on("console", (m) => {
      if (/frame-ancestors|X-Frame-Options|Refused to (frame|display)/i.test(m.text())) refused.push(m.text());
    });
    try {
      await page.goto(`${origin}/`);
      await expect(page.frameLocator("#control").getByText("Control frame renders")).toBeVisible();
      await page.waitForFunction(() => (document.getElementById("target") as HTMLIFrameElement | null)?.dataset.loaded === "1");
      // Time enough for the link page to hydrate, had it loaded (it took less than this when opened directly above).
      await page.waitForTimeout(2_000);
      const framed = page.frames().filter((f) => f !== page.mainFrame());
      const contents = await Promise.all(framed.map((f) => f.content().catch(() => "")));
      expect(contents.some((c) => c.includes(NO_TOKEN)), "the link page rendered inside another origin's frame").toBe(false);
      expect(contents.some((c) => c.includes("Control frame renders"))).toBe(true);
      expect(framed.filter((f) => f.url().startsWith(`${baseURL}/l`)).length, framed.map((f) => f.url()).join(", ")).toBe(0);
      expect(refused.length, "the browser reports the refused frame").toBeGreaterThan(0);
    } finally {
      await new Promise<void>((resolve) => other.close(() => resolve()));
    }
  });
});
