// The canvas check suite pointed at the app (A3; plan 1.5, gate 2): the ten checks the canvas build ran on every
// artboard, run on an app page of the sample test build. This file gathers what the checks read; canvas-gate.spec.ts
// turns it into one test per check.
//
//   1, 2   the design detector at 1440 and 390 (an outside tool: run only where CANVAS_DETECTOR names it)
//   3      touch targets: 24 px with a mouse, 44 px with touch, popups included
//   4      contrast: 4.5 to 1, or 3 to 1 for large text
//   5      every control has a name
//   6      no sideways page scroll, inner scrollers scrolled to their end
//   7      no page error or console error through load, click-through and popups
//   8      every popup closes on Esc, on its Close button and on an outside click, and gives focus back; sheets keep Tab
//   9      every control does something (one level into each popup); no href="#"
//   10     the word list (words.txt): no third-party name, no unfinished wording
import { readFileSync } from "node:fs";

import type { Browser, BrowserContext, ElementHandle, Page } from "@playwright/test";

/** A page the gate checks: an address of the sample test build, the board it shows, and how it opens. */
export type GatePage = {
  board: string;
  path: string;
  /** A phone artboard: checked at 1440, 390 and 320, and every control is crawled at 390. */
  phone?: boolean;
  /** View as (the design's viewer keys): written to rooftec.viewAs before the page runs. Default the Owner. */
  view?: "owner" | "sales-gabe" | "sales-eli" | "gc" | "pm";
  /**
   * The deepest this page is crawled. "top" keeps it at depth top even where CANVAS_GATE_DEPTH asks for full (CI), to hold the canvas job inside its minutes (pages.ts). Default: what CANVAS_GATE_DEPTH asks for.
   */
  depth?: Depth;
  /**
   * `false`: the page has no popup, so check 8 asserts that NO popup opened (`tested === 0`), which is stricter than the
   * default (at least one popup opened and every one behaved). Default: the page has popups.
   */
  popups?: boolean;
};

export const SIZES = {
  wide: { viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false },
  phone: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
  narrow: { viewport: { width: 320, height: 844 }, hasTouch: true, isMobile: true },
} as const;
type Size = keyof typeof SIZES;

const CTRL = 'button,a[href],[role=button],[role=tab],[role=menuitem],[role=menuitemradio],[role=menuitemcheckbox],[role=switch],[role=checkbox],[role=option],input,select,textarea,summary,[tabindex="0"]';
const MAX_KIDS = 40;
/** A popup's Close button: its name starts with one of these words (English and Spanish). */
const CLOSE_RE = /^(close|cancel|cerrar|cancelar|listo)\b/i;
const HELPERS = readFileSync(new URL("./page-helpers.js", import.meta.url), "utf8");

type Control = { k: string; o: number; name: string; tag: string; role: string; type: string; href: string; disabled: boolean; exempt: boolean; shell: boolean; popup: boolean; combo: boolean; inSurf: boolean };
type Snap = { html: string; scroll: number; url: string; aria: string; surf: string };
type Measure = { small: string[]; unnamed: string[]; lowContrast: string[]; overflow: string; inner?: number };
type Act = { result: string; to?: string; err?: string; fresh?: Control[] };
type CkPage = Page & { __loads?: number };

export type Gathered = {
  meas: Record<string, Measure>;
  errors: string[];
  texts: string[];
  hashLinks: string[];
  crawl: { dead: string[]; exempt: string[]; errors: string[]; counted: number; disabled: number };
  pop: { tested: number; faults: string[] };
  log: string[];
  /** Seconds each phase took and the page loads it made: what the CI minutes pay for. */
  phases: { name: string; seconds: number; loads: number }[];
  depth: Depth;
};

/**
 * How deep the two crawls go. "full", as the canvas build ran them: every control, then one level into each popup it
 * opens (check 9), and every popup, then the popups inside it (check 8). "top": every control and every popup on the
 * page, without the second level. CI runs "full" on a pull request and on main alike (ci.yml, the canvas job; main skips it when its pull
 * request passed), and a page with `depth: "top"` (pages.ts) stays at "top" in both; locally the default is "full".
 */
export type Depth = "full" | "top";
export const depthFrom = (v: string | undefined): Depth => (v === "top" ? "top" : "full");
/** The depth one page is crawled at: what CANVAS_GATE_DEPTH asks for, capped by the page's own `depth`. */
export const pageDepth = (gp: Pick<GatePage, "depth">, v: string | undefined): Depth => (gp.depth === "top" ? "top" : depthFrom(v));

/** Check 8's count rule: a page with `popups: false` must open none (stricter than the default's "at least one"). */
export const popupCountFault = (gp: Pick<GatePage, "popups">, tested: number): string | null =>
  gp.popups === false ? (tested === 0 ? null : `this page declares no popup (popups: false), but ${tested} opened`) : tested > 0 ? null : "no popup was opened, so the check looked at nothing";

// In-page calls: the helpers live on window.__ck (page-helpers.js).
type Ck = {
  snap(): Snap;
  controls(sel: string): Control[];
  find(c: Control, sel: string): Element | null;
  surfaces(): Element[];
  texts(): string[];
  hashLinks(): string[];
  measure(touch: boolean): Measure | Promise<Measure>;
  name(e: Element): string;
};
declare global {
  interface Window {
    __ck: Ck;
  }
}

export async function gather(browser: Browser, base: string, gp: GatePage): Promise<Gathered> {
  const URL0 = base + gp.path;
  const depth = pageDepth(gp, process.env.CANVAS_GATE_DEPTH);
  const view = gp.view ?? "owner";
  const log: string[] = [];
  const note = (s: string) => log.push(s);
  const errors: string[] = [];
  const texts = new Set<string>();
  const hashLinks = new Set<string>();
  const meas: Record<string, Measure> = {};
  const crawl = { dead: [] as string[], exempt: [] as string[], errors: [] as string[], counted: 0, disabled: 0 };
  const pop = { tested: 0, faults: [] as string[] };
  const phases: Gathered["phases"] = [];
  let loads = 0;
  let mark = { t: Date.now(), loads: 0 };
  const phase = (name: string) => {
    phases.push({ name, seconds: Math.round((Date.now() - mark.t) / 100) / 10, loads: loads - mark.loads });
    mark = { t: Date.now(), loads };
  };

  async function setupCtx(ctx: BrowserContext) {
    // No request interception: Playwright turns the browser's HTTP cache off on a context with a route, and every one of
    // the gate's thousands of loads would fetch the whole screen again. A control that navigates simply loads the other
    // app address (the sample build serves them all), and "navigates" is read from the address. A request that leaves
    // the app's origin is a page error (check 7): the app makes none (fonts are bundled, A2).
    ctx.on("request", (r) => {
      const u = new globalThis.URL(r.url());
      if (/^https?:$/.test(u.protocol) && u.origin !== new globalThis.URL(base).origin) errors.push(`request left the app: ${u.origin}${u.pathname}`);
    });
    // Each load starts from the board as it opens: all browser storage cleared, then the view written.
    const put = view !== "owner" ? `localStorage.setItem("rooftec.viewAs",${JSON.stringify(view)});` : "";
    await ctx.addInitScript(`try{localStorage.clear();sessionStorage.clear();${put}}catch(e){};${HELPERS}`);
  }
  async function newPage(ctx: BrowserContext, label: string): Promise<CkPage> {
    const p: CkPage = await ctx.newPage();
    p.__loads = 0;
    p.on("pageerror", (e) => errors.push(label + " pageerror: " + String(e.message).slice(0, 200)));
    p.on("console", (m) => {
      if (m.type() === "error") errors.push(label + " console: " + m.text().slice(0, 200) + (/Failed to load resource/.test(m.text()) && m.location().url ? " " + m.location().url : ""));
    });
    p.on("dialog", (d) => void d.dismiss().catch(() => {}));
    return p;
  }
  async function openPage(ctx: BrowserContext, label: string) {
    await setupCtx(ctx);
    return newPage(ctx, label);
  }
  async function load(p: CkPage) {
    p.__loads = (p.__loads ?? 0) + 1;
    loads++;
    await p.goto(URL0, { waitUntil: "load", timeout: 60_000 });
    await p.waitForFunction(() => document.documentElement.getAttribute("data-dc-mounted") && document.querySelector("div.sc-host"), null, { timeout: 20_000 }).catch(() => {});
    await p.evaluate(() => document.fonts && document.fonts.ready).catch(() => {});
    // Still: no change to the page for 150 ms (at most 2 s), so the board's own start-up work is done.
    await p
      .evaluate(
        () =>
          new Promise<void>((done) => {
            const t0 = performance.now();
            let last = t0;
            const mo = new MutationObserver(() => (last = performance.now()));
            mo.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
            const tick = () => {
              const now = performance.now();
              if (now - last >= 150 || now - t0 >= 2000) {
                mo.disconnect();
                done();
              } else setTimeout(tick, 30);
            };
            setTimeout(tick, 30);
          }),
      )
      .catch(() => {});
    // A page that draws a busy state (aria-busy="true", such as the link page's "Opening your documents") is not still
    // until the state is gone: wait for it (at most 5 s), so the crawl reads the page and not its loading state.
    await p.waitForFunction(() => !document.querySelector('[aria-busy="true"]'), null, { timeout: 5000 }).catch(() => {});
  }
  const ctxFor = (s: Size) => browser.newContext({ ...SIZES[s], viewport: { ...SIZES[s].viewport } });
  async function handle(p: Page, c: Control, sel: string): Promise<ElementHandle<Element> | null> {
    const h = await p.evaluateHandle(({ c, sel }) => window.__ck.find(c, sel), { c, sel });
    return h.asElement();
  }
  async function press(p: Page, el: ElementHandle<Element>, touch: boolean, c: Control | null): Promise<ElementHandle<Element> | null> {
    const on = (x: ElementHandle<Element>) => x.evaluate((e) => e.isConnected).catch(() => false);
    for (let t = 0; t < 2; t++) {
      if (t) {
        if (!c) return null;
        const again = await handle(p, c, CTRL);
        if (!again) return null;
        el = again;
      }
      await el.waitForElementState("stable", { timeout: 1000 }).catch(() => {});
      if (!(await on(el))) continue;
      try {
        if (touch) await el.tap({ timeout: 2500 });
        else await el.click({ timeout: 2500 });
        return el;
      } catch {
        if (!(await on(el))) continue;
        try {
          await el.click({ timeout: 2500, force: true });
          return el;
        } catch {
          return null;
        }
      }
    }
    return null;
  }
  // A select gets the last enabled option that is not its current value, as a person's pick does.
  const pick = (el: ElementHandle<Element>) =>
    el
      .evaluate((e) => {
        const s = e as HTMLSelectElement;
        const o = [...s.options].filter((x) => !x.disabled && x.value !== s.value);
        if (!o.length) return false;
        s.value = o[o.length - 1]!.value;
        s.dispatchEvent(new Event("input", { bubbles: true }));
        s.dispatchEvent(new Event("change", { bubbles: true }));
        return true;
      })
      .catch(() => false);
  // Surfaces compared as counts by name: a second sheet of the same name, or one that replaces another, reads as new.
  function newSurf(before: string, after: string) {
    const n: Record<string, number> = {};
    (before ? before.split("|") : []).forEach((x) => (n[x] = (n[x] ?? 0) + 1));
    return (after ? after.split("|") : []).some((x) => (n[x] = (n[x] ?? 0) - 1) < 0);
  }
  const blank: Snap = { html: "", aria: "", surf: "", scroll: 0, url: "(navigating)" };
  const snap = (p: Page) => p.evaluate(() => (window.__ck ? window.__ck.snap() : { html: "", aria: "", surf: "", scroll: 0, url: location.href })).catch(() => blank);
  async function act(p: Page, c: Control, touch: boolean): Promise<Act> {
    let el: ElementHandle<Element> | null = null;
    for (let i = 0; i < 10 && !(el = await handle(p, c, CTRL)); i++) await p.waitForTimeout(200);
    if (!el) return { result: "not-found" };
    const before = await p.evaluate(() => window.__ck.snap());
    const ctlBefore = await p.evaluate((s) => window.__ck.controls(s).map((x) => x.k), CTRL);
    const isText = (c.tag === "input" && !["checkbox", "radio", "button", "submit", "reset", "range"].includes(c.type)) || c.tag === "textarea";
    let typed = false;
    if (isText) {
      if (c.disabled) return { result: "disabled" };
      el = (await press(p, el, false, c)) ?? el;
      await p.keyboard.type(c.combo || c.type === "search" ? "Pr" : "Kestrel", { delay: 15 });
      typed = true;
    } else if (c.tag === "select") await pick(el);
    else if (!(el = await press(p, el, touch, c))) return { result: "click-error" };
    let after = before;
    for (let i = 0; i < 10; i++) {
      await p.waitForTimeout(i ? 120 : 80);
      if (p.isClosed()) return { result: "navigates", to: "(closed)" };
      after = await snap(p);
      if (after.url !== before.url || after.html !== before.html || after.aria !== before.aria || after.surf !== before.surf || Math.abs(after.scroll - before.scroll) > 1) {
        await p.waitForTimeout(250);
        after = await snap(p);
        break;
      }
    }
    const focusMoved = await p
      .evaluate((h) => {
        const a = document.activeElement;
        return !!(a && a !== document.body && h && !h.isConnected) || !!(a && a !== document.body && h && h.isConnected && a !== h && !h.contains(a));
      }, el)
      .catch(() => false);
    if (after.url === "(navigating)" || after.url.split("#")[0] !== URL0 || after.url !== before.url) return { result: "navigates", to: after.url.replace(base, "") };
    const ctlAfter = await p.evaluate((s) => window.__ck.controls(s), CTRL);
    const bk: Record<string, number> = {};
    ctlBefore.forEach((k) => (bk[k] = (bk[k] ?? 0) + 1));
    const fresh: Control[] = [];
    const sk: Record<string, number> = {};
    ctlAfter.forEach((x) => {
      sk[x.k] = (sk[x.k] ?? 0) + 1;
      if (sk[x.k]! > (bk[x.k] ?? 0)) fresh.push(x);
    });
    if (newSurf(before.surf, after.surf)) return { result: "opens", fresh };
    if (typed) {
      const kept = await el.evaluate((e) => String((e as HTMLInputElement).value || "").length > 0).catch(() => false);
      return { result: after.html !== before.html || kept ? "input" : "no-visible-change" };
    }
    if (fresh.length >= 2) return { result: "opens", fresh };
    if (after.html !== before.html || after.aria !== before.aria || after.surf !== before.surf || Math.abs(after.scroll - before.scroll) > 1 || focusMoved) return { result: "changes-state" };
    return { result: "no-visible-change" };
  }

  const sizes: Size[] = gp.phone ? ["wide", "phone", "narrow"] : ["wide", "phone"];
  // 3, 4, 5, 6 on load at each size
  for (const s of sizes) {
    const ctx = await ctxFor(s);
    const p = await openPage(ctx, s);
    await load(p);
    meas[s] = await p.evaluate((t) => window.__ck.measure(t), SIZES[s].hasTouch);
    note(`inner sideways scrollers at ${s}: ${meas[s].inner} scrolled to their end`);
    (await p.evaluate(() => window.__ck.texts())).forEach((t) => texts.add(t));
    (await p.evaluate(() => window.__ck.hashLinks())).forEach((t) => hashLinks.add(t));
    await ctx.close();
  }
  phase("load at each size (checks 3 to 6, 10)");

  // A pool of separate contexts works through a list of jobs in parallel. A job that throws is a fault of its check.
  // The crawl waits far more than it computes, so more pages in flight than cores is faster (measured on 2 cores).
  const WORKERS = Number(process.env.CANVAS_GATE_WORKERS ?? 8);
  const RENEW = 50;
  async function pool<T>(size: Size, jobs: T[], fn: (p: CkPage, j: T) => Promise<void>, sink: string[]) {
    const queue = jobs.slice();
    await Promise.all(
      Array.from({ length: Math.min(WORKERS, queue.length) }, async () => {
        const ctx = await ctxFor(size);
        let p = await openPage(ctx, size);
        while (queue.length) {
          const j = queue.shift()!;
          let bad = false;
          try {
            await fn(p, j);
          } catch (e) {
            bad = true;
            const m = `${size}: ${(j as { name?: string }).name ?? "job"} (check stopped: ${String(e).slice(0, 140)})`;
            note("job error " + m);
            sink.push(m);
          }
          if (bad || (p.__loads ?? 0) >= RENEW) {
            await p.close().catch(() => {});
            p = await newPage(ctx, size);
          }
        }
        await ctx.close();
      }),
    );
  }
  async function listControls(size: Size): Promise<Control[]> {
    const ctx = await ctxFor(size);
    const p = await openPage(ctx, size);
    await load(p);
    const list = await p.evaluate((sel) => window.__ck.controls(sel), CTRL);
    await ctx.close();
    return list;
  }
  async function collect(p: Page) {
    try {
      // Only the page under test: a control that navigated left another board on screen.
      const here = await p.evaluate((u) => location.href.split("#")[0] === u && !!window.__ck, URL0);
      if (!here) return;
      (await p.evaluate(() => window.__ck.texts())).forEach((t) => texts.add(t));
      (await p.evaluate(() => window.__ck.hashLinks())).forEach((t) => hashLinks.add(t));
    } catch {
      /* the page was navigating */
    }
  }
  function judge(s: Size, c: Control, r: Act, parent: Control | null) {
    const where = s + (parent ? ` in “${parent.name}”` : "") + ": " + (c.name || c.tag);
    if (r.result === "no-visible-change") (c.exempt ? crawl.exempt : crawl.dead).push(where);
    else if (r.result === "click-error" || r.result === "error" || r.result === "not-found") crawl.errors.push(`${where} (${r.result}${r.err ? ": " + r.err : ""})`);
    note(`click ${where} → ${r.result}${r.to ? " " + r.to : ""}`);
  }

  // 9: click-through. Wide: every control. Phone: the shell controls (every control on a phone artboard). One level into each popup.
  for (const s of ["wide", "phone"] as const) {
    const touch = SIZES[s].hasTouch;
    let list = await listControls(s);
    if (s === "phone" && !gp.phone) list = list.filter((c) => c.shell);
    crawl.disabled += list.filter((c) => c.disabled).length;
    await pool(
      s,
      list.filter((c) => !c.disabled),
      async (p, c) => {
        await load(p);
        const r = await act(p, c, touch).catch((e: unknown) => ({ result: "error", err: String(e).slice(0, 120) }) as Act);
        crawl.counted++;
        await collect(p);
        judge(s, c, r, null);
        if (r.result !== "opens" || depth === "top") return;
        for (const k of (r.fresh ?? []).filter((x) => !x.disabled).slice(0, MAX_KIDS)) {
          await load(p);
          const o = await handle(p, c, CTRL);
          if (!o) continue;
          if (c.tag === "input" || c.tag === "textarea") {
            await press(p, o, false, c);
            await p.keyboard.type(c.combo || c.type === "search" ? "Pr" : "Kestrel", { delay: 15 });
          } else if (c.tag === "select") await pick(o);
          else await press(p, o, touch, c);
          for (let i = 0; i < 16 && !(await handle(p, k, CTRL)); i++) await p.waitForTimeout(125);
          await p.waitForTimeout(150);
          const rk = await act(p, k, touch).catch((e: unknown) => ({ result: "error", err: String(e).slice(0, 120) }) as Act);
          crawl.counted++;
          await collect(p);
          judge(s, k, rk, c);
        }
      },
      crawl.errors,
    );
  }

  phase("click-through (check 9)");

  // 8: popups. Esc and the Close button close and give focus back; an outside click closes; sheets keep Tab inside.
  async function openWith(p: Page, t: Control, touch: boolean, parent?: Control | null): Promise<boolean> {
    if (parent && !(await openWith(p, parent, touch))) return false;
    const before = await p.evaluate(() => window.__ck.snap().surf);
    const el = await handle(p, t, CTRL);
    if (!el) return false;
    await el.evaluate((e) => e.setAttribute("data-ck-trigger", "1")).catch(() => {});
    if (t.combo) {
      await press(p, el, false, t);
      await p.keyboard.type("Pr", { delay: 15 });
    } else if (!(await press(p, el, touch, t))) return false;
    for (let i = 0; i < 12; i++) {
      await p.waitForTimeout(i ? 120 : 250);
      const after = await p.evaluate(() => window.__ck.snap().surf).catch(() => "");
      if (newSurf(before, after)) {
        await p.waitForTimeout(200);
        return true;
      }
    }
    return false;
  }
  async function settle(p: Page, n: number) {
    for (let i = 0; i < 12; i++) {
      await p.waitForTimeout(120);
      if (await p.evaluate((k) => window.__ck.surfaces().length < k, n).catch(() => true)) {
        await p.waitForTimeout(150);
        return;
      }
    }
  }
  const surfaces = (p: Page) => p.evaluate(() => window.__ck.surfaces().length);
  async function testPopup(p: CkPage, s: Size, touch: boolean, t: Control, parent: Control | null): Promise<Control[]> {
    const label = s + ": " + (parent ? parent.name + " › " : "") + t.name;
    pop.tested++;
    const focusOk = () =>
      p.evaluate((par) => {
        const a = document.activeElement;
        if (!a) return false;
        if (a.getAttribute("data-ck-trigger") === "1") return true;
        return par ? !!a.closest('[data-ck-parent="1"]') || a.getAttribute("data-ck-parent") === "1" : false;
      }, !!parent);
    const markParent = async () => {
      if (!parent) return;
      const pe = await handle(p, parent, CTRL);
      if (pe) await pe.evaluate((e) => e.setAttribute("data-ck-parent", "1")).catch(() => {});
    };
    const reopen = async () => {
      await load(p);
      await markParent();
      if (parent) {
        await openWith(p, parent, touch);
        await markParent();
      }
    };
    // Esc
    await reopen();
    if (!(await openWith(p, t, touch))) {
      pop.faults.push(label + ": does not open");
      return [];
    }
    const inner = parent ? [] : (await p.evaluate((sel) => window.__ck.controls(sel), CTRL)).filter((c) => c.popup && c.inSurf && !c.disabled);
    await collect(p);
    const info = await p.evaluate((re) => {
      const ss = window.__ck.surfaces();
      const top = ss[ss.length - 1];
      return top ? { modal: top.getAttribute("aria-modal") === "true", role: top.getAttribute("role"), close: !![...top.querySelectorAll("button,a")].find((b) => new RegExp(re, "i").test(window.__ck.name(b))) } : null;
    }, CLOSE_RE.source);
    const n1 = await surfaces(p);
    // contrast and size inside the open popup
    const m = await p.evaluate((tt) => window.__ck.measure(tt), touch);
    const acc = (meas["popups at " + s] ??= { small: [], unnamed: [], lowContrast: [], overflow: "" });
    for (const k of ["small", "unnamed", "lowContrast"] as const) m[k].forEach((x) => (acc[k].includes(x) ? null : acc[k].push(x)));
    if (m.overflow && !acc.overflow) acc.overflow = `${m.overflow} (${t.name} open)`;
    if (info?.modal) {
      let out = false;
      for (let i = 0; i < 14; i++) {
        await p.keyboard.press("Tab");
        const inside = await p.evaluate(() => {
          const ss = window.__ck.surfaces();
          const top = ss[ss.length - 1];
          return !!(top && top.contains(document.activeElement));
        });
        if (!inside) {
          out = true;
          break;
        }
      }
      if (out) pop.faults.push(label + ": Tab leaves the sheet");
    }
    await p.keyboard.press("Escape");
    await settle(p, n1);
    if (!(await p.evaluate((n) => window.__ck.surfaces().length < n, n1))) pop.faults.push(label + ": Esc does not close");
    else if (!(await focusOk())) pop.faults.push(label + ": Esc does not return focus to the trigger");
    if (t.combo) return inner;
    // Close button (dialogs and sheets)
    if (info && info.role !== "menu" && info.role !== "listbox") {
      if (!info.close) pop.faults.push(label + ": no Close button");
      else {
        await reopen();
        if (await openWith(p, t, touch)) {
          const nb = await surfaces(p);
          const ok = await p.evaluate((re) => {
            const ss = window.__ck.surfaces();
            const top = ss[ss.length - 1]!;
            const b = [...top.querySelectorAll("button,a")].find((x) => new RegExp(re, "i").test(window.__ck.name(x))) as HTMLElement | undefined;
            if (!b) return false;
            b.click();
            return true;
          }, CLOSE_RE.source);
          await settle(p, nb);
          if (!ok || !(await p.evaluate((n) => window.__ck.surfaces().length < n, nb))) pop.faults.push(label + ": Close button does not close");
          else if (!(await focusOk())) pop.faults.push(label + ": Close button does not return focus to the trigger");
        }
      }
    }
    // Outside click
    await reopen();
    if (await openWith(p, t, touch)) {
      const nb = await surfaces(p);
      const pt = await p.evaluate(() => {
        const ss = window.__ck.surfaces();
        const top = ss[ss.length - 1];
        const trig = document.querySelector('[data-ck-trigger="1"]');
        const cands: [number, number][] = [
          [innerWidth - 6, innerHeight - 6],
          [6, innerHeight - 6],
          [innerWidth / 2, innerHeight - 6],
          [6, 6],
          [innerWidth - 6, 6],
          [innerWidth / 2, innerHeight / 2],
        ];
        for (const [x, y] of cands) {
          const e = document.elementFromPoint(x, y);
          if (!e) continue;
          if (top && top.contains(e)) continue;
          if (trig && trig.contains(e)) continue;
          if (e.closest('a,button,input,select,textarea,[role=button],[role=option],[tabindex="0"]')) continue;
          return [x, y] as [number, number];
        }
        return null;
      });
      if (!pt) {
        if (info?.modal) note(`popup: ${label}: the sheet fills the screen, so there is no outside to click`);
        else pop.faults.push(label + ": no empty spot found for the outside click");
      } else {
        await p.mouse.click(pt[0], pt[1]);
        await settle(p, nb);
        if (!(await p.evaluate((n) => window.__ck.surfaces().length < n, nb))) pop.faults.push(label + ": outside click does not close");
      }
    }
    return inner;
  }
  for (const s of ["wide", "phone"] as const) {
    const touch = SIZES[s].hasTouch;
    let trig = (await listControls(s)).filter((c) => (c.popup || c.combo) && !c.disabled && !c.inSurf);
    if (s === "phone" && !gp.phone) trig = trig.filter((c) => c.shell);
    await pool(
      s,
      trig,
      async (p, t) => {
        const inner = await testPopup(p, s, touch, t, null);
        if (depth === "full") for (const k of inner.slice(0, 12)) await testPopup(p, s, touch, k, t);
      },
      pop.faults,
    );
  }

  phase("popups (check 8)");
  return { meas, errors, texts: [...texts], hashLinks: [...hashLinks], crawl, pop, log, phases, depth };
}

export type WordTerm = { term: string; list: "A" | "B" | "C"; re: RegExp; allow: RegExp | null };

/** Reads words.txt: lists A and B always fail; list C fails outside its allowed pattern. List B is stored base64. */
export function readWords(text: string): WordTerm[] {
  const out: WordTerm[] = [];
  let cur: "A" | "B" | "C" | null = null;
  for (const raw of text.split("\n")) {
    const l = raw.trim();
    if (!l || l.startsWith("#")) continue;
    const h = /^\[([ABC])\]$/.exec(l);
    if (h) {
      cur = h[1] as "A" | "B" | "C";
      continue;
    }
    if (!cur) continue;
    let term = l;
    let allow: string | null = null;
    if (l.includes(" | ")) {
      term = l.slice(0, l.indexOf(" | ")).trim();
      allow = l.slice(l.indexOf(" | ") + 3).trim();
    }
    if (term.startsWith("b64:")) term = Buffer.from(term.slice(4), "base64").toString("utf8");
    let exact = false;
    if (term.startsWith("=")) {
      exact = true;
      term = term.slice(1);
    }
    const esc = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+");
    const plural = /^[A-Za-z]+$/.test(term) ? "(?:s|es)?" : "";
    out.push({ term, list: cur, allow: allow ? new RegExp(allow, exact ? "g" : "gi") : null, re: new RegExp("(?<![A-Za-z0-9])" + esc + plural + "(?![A-Za-z0-9])", exact ? "g" : "gi") });
  }
  return out;
}

/** The word hits in `texts`. A list B name is never written out: the report gives its number and masks it. */
export function wordHits(words: WordTerm[], texts: string[]): { hits: string[]; allowed: string[] } {
  const hits: string[] = [];
  const allowed: string[] = [];
  const has = (re: RegExp, t: string) => {
    re.lastIndex = 0;
    return re.test(t);
  };
  for (const t of texts) {
    words.forEach((w, i) => {
      if (!has(w.re, t)) return;
      const rest = w.allow ? t.replace(w.allow, " ") : t;
      const what = w.list === "B" ? `B name #${i + 1} in “${t.replace(w.re, "‹name›").slice(0, 90)}”` : `${w.list} “${w.term}” in “${t.slice(0, 90)}”`;
      (has(w.re, rest) ? hits : allowed).push(what);
    });
  }
  return { hits, allowed };
}
