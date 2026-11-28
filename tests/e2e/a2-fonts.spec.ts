import { expect, test } from "@playwright/test";

// A2 (plan 1.1, Fonts row): the design's typefaces, IBM Plex Sans 400-700 and IBM Plex Mono 400-600, are bundled with
// the app and served by it. No request leaves for an outside font host, so the crew phone works offline. The production
// build serves every page with the root's font sheet; this loads a page, asks the browser for every face the design
// uses, and checks each request the page made. Needs no database.

const FACES = [
  ...[400, 500, 600, 700].map((w) => `${w} 16px "IBM Plex Sans"`),
  ...[400, 500, 600].map((w) => `${w} 16px "IBM Plex Mono"`),
];
// Hosts that serve fonts to other sites; none may be asked, by any page, for anything.
const FONT_HOSTS = /(^|\.)(fonts\.googleapis\.com|fonts\.gstatic\.com|use\.typekit\.net|p\.typekit\.net|fonts\.bunny\.net|fast\.fonts\.net|use\.fontawesome\.com|cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|unpkg\.com)$/;

test("the design's typefaces load from the app itself, and no request leaves for an outside font host", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const requests: { url: string; type: string }[] = [];
  page.on("request", (r) => requests.push({ url: r.url(), type: r.resourceType() }));
  const fontResponses: { url: string; status: number }[] = [];
  page.on("response", (r) => {
    if (r.request().resourceType() === "font") fontResponses.push({ url: r.url(), status: r.status() });
  });

  await page.goto("/sign-in", { waitUntil: "networkidle" });
  // the root's sheets: the design's font faces and tokens, each from the app's own assets
  const sheets = await page.evaluate(() => [...document.querySelectorAll('link[rel="stylesheet"]')].map((l) => (l as HTMLLinkElement).href));
  expect(sheets.some((h) => /\/assets\/fonts-[^/]+\.css$/.test(h)), sheets.join("\n")).toBe(true);
  for (const h of sheets) expect(new URL(h).origin, h).toBe(origin);

  // every @font-face the page has names a file on the app's own origin
  const sources = await page.evaluate(() => {
    const out: string[] = [];
    for (const s of [...document.styleSheets]) {
      for (const r of [...s.cssRules]) if (r instanceof CSSFontFaceRule) out.push(r.style.getPropertyValue("src"));
    }
    return out;
  });
  expect(sources.length).toBeGreaterThan(30);
  for (const src of sources) {
    for (const m of src.matchAll(/url\("?([^")]+)"?\)/g)) expect(new URL(m[1]!, origin).origin, src).toBe(origin);
  }

  // ask for each face the design uses; each loads, from the app
  const loaded = await page.evaluate(async (faces) => {
    const out: Record<string, boolean> = {};
    for (const f of faces) {
      await document.fonts.load(f, "Rooftec 0123 ñ");
      out[f] = document.fonts.check(f, "Rooftec 0123 ñ");
    }
    return out;
  }, FACES);
  for (const f of FACES) expect(loaded[f], f).toBe(true);
  await page.waitForLoadState("networkidle");

  const fonts = requests.filter((r) => r.type === "font");
  expect(fonts.filter((r) => /ibm-plex-(sans|mono)-latin-/.test(r.url)).length).toBeGreaterThanOrEqual(FACES.length);
  for (const r of fonts) expect(new URL(r.url).origin, r.url).toBe(origin);
  for (const r of fontResponses) expect(r.status, r.url).toBe(200);
  const outside = requests.filter((r) => new URL(r.url).origin !== origin);
  expect(outside.filter((r) => FONT_HOSTS.test(new URL(r.url).hostname)), "requests to a font host").toEqual([]);
  expect(outside, "requests that left the app").toEqual([]);
});
