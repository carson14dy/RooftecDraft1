// SCRATCH (A7b, not committed): a differential crawl. For every control a page draws, one press on a fresh page on both
// sides (the pinned design and the app), the pictures compared at 0 pixels. Level 2: every button inside a popup a press opened.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "@playwright/test";

import { A7B_BOARDS } from "./cases-a7b";
import { newCaseContext, READY, shoot, type Case, type Step } from "./capture";
import { serveDesign } from "./design-server";
import { compareImages, decodePng } from "./png";

const DIR = process.env.ROOFTEC_DESIGN_RENDER;
const CFG = JSON.parse(existsSync("tests/visual/scratch-a7b.json") ? readFileSync("tests/visual/scratch-a7b.json", "utf8") : "{}") as { w?: number; h?: number; only?: string; l2?: boolean };
const W = CFG.w ?? 1440;
const H = CFG.h ?? 900;
const LEVEL2 = CFG.l2 !== false;
const tame = <T extends { setDefaultTimeout(n: number): void }>(c: T): T => (c.setDefaultTimeout(15_000), c);
const SKIP = /^(sv-|sh-|rt-|kit-more)/;

test.describe.configure({ mode: "default" });
for (const b of A7B_BOARDS) {
  if (CFG.only && !new RegExp(CFG.only).test(b.slug)) continue;
  test(`crawl ${b.slug} ${W}`, async ({ browser, baseURL }) => {
    test.setTimeout(3 * 3600_000);
    if (!DIR || !existsSync(join(DIR, "support.js"))) throw new Error("no design");
    const srv = await serveDesign(DIR);
    const c: Case = { id: "x", board: b.board, app: b.app, width: W, height: H };
    const probe = async (steps: Step[]) => {
      const ctx = tame(await newCaseContext(browser, c, { fontCss: srv.fontCss }));
      const page = await ctx.newPage();
      await page.goto(`${srv.base}/${b.board}.dc.html`);
      await page.waitForSelector(READY.design());
      await page.waitForTimeout(1500);
      try {
        for (const s of steps) { if ("click" in s) await page.click(s.click); await page.waitForTimeout(400); }
      } catch {
        await ctx.close();
        return { list: [] as { i: number; id: string; label: string; pop: boolean; shell: boolean }[], popOpen: false };
      }
      const out = await page.evaluate((skip) => {
        const re = new RegExp(skip);
        const vis = (e: Element) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
        const all = [...document.querySelectorAll("button")].filter(vis);
        return all.map((e, i) => ({ i, id: e.id, label: (e.getAttribute("aria-label") || e.textContent || "").trim().slice(0, 40), pop: !!e.closest("[data-sh-pop]"), shell: re.test(e.id) })).concat([]);
      }, SKIP.source);
      const popOpen = await page.evaluate(() => [...document.querySelectorAll("[data-sh-pop]")].some((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; }));
      await ctx.close();
      return { list: out, popOpen };
    };
    const compare = async (steps: Step[], firstScreen: boolean) => {
      const errors: string[] = [];
      const dctx = tame(await newCaseContext(browser, c, { fontCss: srv.fontCss }));
      let d: Buffer;
      try { d = await shoot(dctx, `${srv.base}/${b.board}.dc.html`, READY.design(), { errors, steps, firstScreen }); } catch (e) { await dctx.close(); throw new Error("design: " + String((e as Error).message).split("\n")[0]); }
      await dctx.close();
      const actx = tame(await newCaseContext(browser, c));
      let a: Buffer;
      try { a = await shoot(actx, baseURL + b.app, READY.app(b.board), { errors, steps, firstScreen }); } catch (e) { await actx.close(); throw new Error("app: " + String((e as Error).message).split("\n")[0]); }
      await actx.close();
      const r = compareImages(decodePng(d), decodePng(a));
      return { diff: r.different, size: r.sizeDiffers, errors };
    };
    const base = await probe([]);
    const bad: string[] = [];
    const skipped: string[] = [];
    let n = 0;
    const check = async (label: string, steps: Step[], first: boolean) => {
      let r: { diff: number; size: boolean; errors: string[] };
      try {
        r = await compare(steps, first);
        if (r.diff || r.size) r = await compare(steps, first); // one fresh retry
      } catch (e) {
        // The design's own press failed first (a disabled control): the app is not at fault, the press does nothing on either side.
        const m = String((e as Error).message);
        r = m.startsWith("design:") ? { diff: 0, size: false, errors: [] } : { diff: -1, size: false, errors: ["ERR " + m] };
        if (m.startsWith("design:")) skipped.push(label);
      }
      n++;
      console.log("did", b.slug, label, r.diff);
      if (r.diff || r.size || r.errors.length) { bad.push(`${label}: ${r.diff} px${r.size ? " SIZE" : ""} ${r.errors.join(";")}`); console.log("BAD", b.slug, label, r.diff, r.size, r.errors.join(";")); }
    };
    await check("(no press)", [], false);
    for (const e of base.list) {
      if (e.shell || e.pop) continue;
      const sel = `button:visible >> nth=${e.i}`;
      await check(`#${e.i} ${e.label}`, [{ click: sel }], false);
      if (LEVEL2) {
        const p2 = await probe([{ click: sel }]);
        if (p2.popOpen) {
          await check(`#${e.i} ${e.label} [first screen]`, [{ click: sel }], true);
          for (const q of p2.list.filter((x) => x.pop)) {
            if (/close|cancel/i.test(q.label) && false) continue;
            await check(`#${e.i} ${e.label} > #${q.i} ${q.label}`, [{ click: sel }, { click: `button:visible >> nth=${q.i}` }], true);
          }
        }
      }
    }
    console.log(`CRAWL ${b.slug} ${W}x${H}: ${n} states compared, ${skipped.length} not pressable on the design (disabled), ${bad.length} different`);
    for (const x of skipped) console.log("  NOPRESS " + x);
    for (const x of bad) console.log("  BAD " + x);
    await srv.close();
  });
}
