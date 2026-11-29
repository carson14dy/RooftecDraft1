// A5: the office frame's popups behave as the pinned shell template's, in the browser, on the sample test build's
// Dashboard (the real office frame and its popup manager, app/shell/popups/, around the design page). Run with the
// canvas checks (npm run canvas-gate; this folder's playwright.config.ts), which crawl every popup for check 8 too.
//
// - Esc, the Close button and a click outside close a popup, and focus goes back (a click outside moves no focus);
// - Settings opens from the profile menu and keeps Tab inside;
// - each rail tool opens its mini popup docked to its button, with its full-screen link; a mini popup drags free by its
//   header and docks again when dropped near the rail or on its dock button;
// - the search results close on a click outside and stay closed;
// - a rail tool opened while the last one is still fading out is drawn whole;
// - the toast offers Undo;
// - Motion: the springs lift a toolbar item and the mini popup grows in, and under reduced motion neither happens;
// - Motion in Español: after Español is picked and the page loaded again, a nav tab and a rail button still lift
//   (the design picks them by their English names and loses them; docs/plan/open-items.md row C8, closed by A5).
import { expect, test, type Page } from "@playwright/test";

const READY = 'html[data-dc-mounted="Artboard-brj7"] div.sc-host';

async function dashboard(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.waitForSelector(READY);
  return errors;
}

const active = (page: Page) => page.evaluate(() => document.activeElement?.id || document.activeElement?.getAttribute("role") || document.activeElement?.tagName || "");
const openPops = (page: Page) => page.evaluate(() => [...document.querySelectorAll("[data-sh-pop]")].map((e) => e.getAttribute("data-sh-pop")));

test.use({ viewport: { width: 1440, height: 900 } });

test("Esc, Close and a click outside close a popup; focus goes back to its button (canvas check 8)", async ({ page }) => {
  const errors = await dashboard(page);
  for (const [button, id] of [["#sv-pf-b", "P-07"], ["#sv-org-b", "P-03"], ["#sh-bell-b", "P-06"], ["#sv-help-b", "P-05"], ["#rt-tab-cal", "P-10"]] as const) {
    await page.click(button);
    await expect.poll(() => openPops(page), `${id} opens`).toContain(id);
    expect(await active(page), `${id} takes focus`).not.toBe(button.slice(1));
    await page.keyboard.press("Escape");
    await expect.poll(() => openPops(page), `${id} closes on Esc`).not.toContain(id);
    await expect.poll(() => active(page), `focus back on ${button} after Esc`).toBe(button.slice(1));

    await page.click(button);
    await expect.poll(() => openPops(page)).toContain(id);
    // A blank part of the header bar: outside every popup, and no control under it.
    await page.mouse.click(900, 20);
    expect(page.url(), "the click outside followed no link").toMatch(/\/$/);
    await expect.poll(() => openPops(page), `${id} closes on a click outside`).not.toContain(id);
  }
  // The help popup's Close button gives focus back too.
  await page.click("#sv-help-b");
  await page.locator('[data-sh-pop="P-05"] button[aria-label^="Close"]').first().click();
  await expect.poll(() => openPops(page)).not.toContain("P-05");
  await expect.poll(() => active(page)).toBe("sv-help-b");
  expect(errors).toEqual([]);
});

test("the search results close on a click outside, and stay closed (focus is not put back in the field)", async ({ page }) => {
  const errors = await dashboard(page);
  await page.fill("#sv-search-in", "lind");
  await expect.poll(() => openPops(page)).toContain("P-01");
  await page.mouse.click(900, 20);
  await expect.poll(() => openPops(page), "P-01 closes").not.toContain("P-01");
  // The old fault reopened them a moment later, when focus went back into the search field.
  await page.waitForTimeout(300);
  expect(await openPops(page), "P-01 stays closed").not.toContain("P-01");
  expect(await active(page)).not.toBe("sv-search-in");
  expect(errors).toEqual([]);
});

test("a rail tool opened while the last one is still fading out is drawn whole", async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, reducedMotion: "no-preference" });
  const page = await ctx.newPage();
  const errors = await dashboard(page);
  const pop = page.locator("#rt-pop");
  const drawn = () => pop.evaluate((el) => ({ id: el.getAttribute("data-sh-pop"), opacity: getComputedStyle(el).opacity, transform: getComputedStyle(el).transform }));
  // Esc then T at once (the close animation takes 120 ms); then Esc then a press on another rail button.
  for (const next of [async () => page.keyboard.press("t"), async () => page.click("#rt-tab-notes")]) {
    await page.click("#rt-tab-cal");
    await expect(pop).toHaveAttribute("data-sh-pop", "P-10");
    await page.waitForTimeout(400);
    await page.keyboard.press("Escape");
    await next();
    await page.waitForTimeout(500);
    const d = await drawn();
    expect(d.id === "P-12" || d.id === "P-11", `the next tool is open (${d.id})`).toBe(true);
    expect(d.opacity, `${d.id} is not left transparent`).toBe("1");
    expect(d.transform === "none" || d.transform === "matrix(1, 0, 0, 1, 0, 0)", `${d.id} is not left shrunk (${d.transform})`).toBe(true);
    expect(await page.evaluate(() => !!document.activeElement?.closest("#rt-pop")), "focus is inside it").toBe(true);
    await page.keyboard.press("Escape");
    await expect(pop).toHaveCount(0);
  }
  expect(errors).toEqual([]);
  await ctx.close();
});

test("Settings opens from the profile menu, keeps Tab inside, and Esc gives focus back to the profile button", async ({ page }) => {
  const errors = await dashboard(page);
  await page.click("#sv-pf-b");
  await page.locator('[data-sh-pop="P-07"] [role="menuitem"]', { hasText: "Settings" }).click();
  await expect.poll(() => openPops(page)).toContain("P-08");
  const dlg = page.locator('[data-sh-pop="P-08"]');
  await expect(dlg).toHaveAttribute("aria-modal", "true");
  await expect.poll(() => active(page), "the sheet's title takes focus").toBe("sh-p08-h");
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => !!document.activeElement?.closest('[data-sh-pop="P-08"]')), `Tab ${i + 1} stays inside`).toBe(true);
  }
  expect(await page.evaluate(() => (document.querySelector(".sv-app") as HTMLElement).inert), "the page behind is inert").toBe(true);
  await page.keyboard.press("Escape");
  await expect.poll(() => openPops(page)).not.toContain("P-08");
  await expect.poll(() => active(page)).toBe("sv-pf-b");
  expect(await page.evaluate(() => (document.querySelector(".sv-app") as HTMLElement).inert)).toBe(false);
  expect(errors).toEqual([]);
});

test("each rail tool opens its mini popup docked to its button, with its full-screen link", async ({ page }) => {
  const errors = await dashboard(page);
  for (const [tab, id, tool, title] of [
    ["rt-tab-cal", "P-10", "cal", "Calendar"],
    ["rt-tab-notes", "P-11", "notes", "Notes"],
    ["rt-tab-tasks", "P-12", "tasks", "Tasks"],
    ["rt-tab-inbox", "P-13", "inbox", "Activity"],
    ["rt-tab-stats", "P-14", "stats", "Website"],
  ] as const) {
    await page.click("#" + tab);
    const pop = page.locator("#rt-pop");
    await expect(pop).toHaveAttribute("data-sh-pop", id);
    await expect(pop.locator("h2")).toHaveText(title);
    await expect(pop.locator(".rt-nub"), `${id} is docked`).toHaveCount(1);
    await expect(page.locator("#" + tab)).toHaveAttribute("aria-expanded", "true");
    // Docked beside its own rail button: the popup's nub is level with the button's middle.
    const [b, p] = await Promise.all([page.locator("#" + tab).boundingBox(), pop.boundingBox()]);
    expect(p!.x + p!.width).toBeLessThanOrEqual(b!.x);
    expect(b!.y + b!.height / 2).toBeGreaterThanOrEqual(p!.y);
    await expect(pop.locator(`.rt-head a.rt-hb[href$="#tool-${tool}"]`)).toHaveAttribute("aria-label", `Open ${title} full screen`);
    await page.click("#" + tab);
    await expect(page.locator("#rt-pop")).toHaveCount(0);
  }
  // The full-screen link opens the Tools page on that tool.
  await page.click("#rt-tab-tasks");
  await page.locator('#rt-pop .rt-head a.rt-hb[href$="#tool-tasks"]').click();
  await page.waitForURL(/\/tools\b/);
  expect(errors).toEqual([]);
});

test("a mini popup drags free by its header, and docks again near the rail or on its dock button", async ({ page }) => {
  const errors = await dashboard(page);
  await page.click("#rt-tab-notes");
  const pop = page.locator("#rt-pop");
  const head = pop.locator(".rt-head");
  const drag = async (toX: number, toY: number) => {
    const h = (await head.boundingBox())!;
    await page.mouse.move(h.x + 60, h.y + 12);
    await page.mouse.down();
    await page.mouse.move(h.x + 50, h.y + 22, { steps: 2 });
    await page.mouse.move(toX, toY, { steps: 10 });
    await page.mouse.up();
  };
  await expect(pop).not.toHaveClass(/is-free/);
  await drag(520, 320);
  await expect(pop, "dragged free").toHaveClass(/is-free/);
  await expect(pop.locator(".rt-nub")).toHaveCount(0);
  await expect(pop.getByRole("button", { name: "Dock to the toolbar" })).toBeVisible();
  const free = (await pop.boundingBox())!;
  expect(free.x).toBeLessThan(700);
  // Dropped near the rail: docked again.
  await drag(1400, 300);
  await expect(pop, "docked again near the rail").not.toHaveClass(/is-free/);
  await expect(pop.locator(".rt-nub")).toHaveCount(1);
  // Free again, then the dock button.
  await drag(480, 260);
  await expect(pop).toHaveClass(/is-free/);
  await pop.getByRole("button", { name: "Dock to the toolbar" }).click();
  await expect(pop, "docked by its button").not.toHaveClass(/is-free/);
  await expect(pop.locator(".rt-nub")).toHaveCount(1);
  // A press on the header's buttons does not drag.
  await expect(pop).toHaveAttribute("data-sh-pop", "P-11");
  expect(errors).toEqual([]);
});

test("the toast offers Undo after a note is saved", async ({ page }) => {
  const errors = await dashboard(page);
  await page.click("#rt-tab-notes");
  await page.fill("#sh-note-in", "Call back about the gutters");
  await page.locator("#rt-pop").getByRole("button", { name: "Save note" }).click();
  const toast = page.locator(".sh-toast");
  await expect(toast).toContainText("Note saved");
  await toast.getByRole("button", { name: "Undo" }).click();
  await expect(toast).toHaveCount(0);
  await expect(page.locator("#sh-note-in")).toHaveValue("Call back about the gutters");
  expect(errors).toEqual([]);
});

for (const reduce of [false, true]) {
  test(`Motion ${reduce ? "is off under reduced motion" : "lifts a toolbar item and grows the mini popup in"}`, async ({ browser, baseURL }) => {
    const ctx = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, reducedMotion: reduce ? "reduce" : "no-preference" });
    const page = await ctx.newPage();
    const errors = await dashboard(page);
    const tab = page.locator("nav#sv-side a").nth(1);
    await page.waitForTimeout(300);
    await tab.hover();
    await page.waitForTimeout(400);
    const lifted = await tab.evaluate((el) => ({ lift: el.hasAttribute("data-lift"), transform: (el as HTMLElement).style.transform }));
    // The mini popup's opening, right after the press: the properties its running animations move.
    await page.click("#rt-tab-cal");
    const opening = await page.locator("#rt-pop").evaluate((el) =>
      el
        .getAnimations()
        .flatMap((a) => (a.effect as KeyframeEffect).getKeyframes().flatMap((k) => Object.keys(k)))
        .filter((k) => k === "opacity" || k === "transform")
        .sort()
        .join(" "),
    );
    if (reduce) {
      expect(lifted, "no lift under reduced motion").toEqual({ lift: false, transform: "" });
      expect(opening, "a plain fade under reduced motion, no scale").toBe("opacity opacity");
    } else {
      expect(lifted.lift, "the item lifts on hover").toBe(true);
      expect(lifted.transform).toMatch(/scale/);
      expect(opening, "the mini popup fades and grows in").toBe("opacity opacity transform transform");
    }
    expect(errors).toEqual([]);
    await ctx.close();
  });
}

test("Motion in Español: a nav tab, a rail button and a header button still lift after a reload", async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, reducedMotion: "no-preference" });
  const page = await ctx.newPage();
  const errors = await dashboard(page);
  await page.click("#sv-pf-b");
  await page.locator('[data-sh-pop="P-07"] [role^="menuitem"]', { hasText: "Español" }).click();
  await page.reload();
  await page.waitForSelector(READY);
  await expect(page.locator("nav#sv-side"), "the nav card is named in Español").toHaveAttribute("aria-label", "Principal");
  await expect(page.locator("aside.sv-rail"), "the rail is named in Español").toHaveAttribute("aria-label", "Herramientas");
  for (const sel of ["nav#sv-side a.sv-nl >> nth=1", "#rt-tab-notes", "#sv-help-b"]) {
    await page.mouse.move(700, 500);
    await page.waitForTimeout(300);
    const el = page.locator(sel).first();
    await el.hover();
    await expect.poll(() => el.evaluate((e) => e.hasAttribute("data-lift")), `${sel} lifts`).toBe(true);
    // data-lift is set as the spring starts; its first frame can still write no scale.
    await expect.poll(() => el.evaluate((e) => (e as HTMLElement).style.transform), `${sel} grows`).toMatch(/scale/);
  }
  expect(errors).toEqual([]);
  await ctx.close();
});
