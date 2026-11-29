// SCRATCH (A7b, not committed): the role and state matrix. Each board, each View as, each panel state and each page tweak,
// the app against the pinned design at 0 pixels (whole page unless the config says first screen).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "@playwright/test";

import { A7B_BOARDS } from "./cases-a7b";
import { newCaseContext, READY, shoot, type Case } from "./capture";
import { serveDesign } from "./design-server";
import { compareImages, decodePng } from "./png";

const DIR = process.env.ROOFTEC_DESIGN_RENDER;
const CFG = JSON.parse(existsSync("tests/visual/scratch-a7b.json") ? readFileSync("tests/visual/scratch-a7b.json", "utf8") : "{}") as { w?: number; h?: number; only?: string; first?: boolean };
const W = CFG.w ?? 1440;
const H = CFG.h ?? 900;
const tame = <T extends { setDefaultTimeout(n: number): void }>(c: T): T => (c.setDefaultTimeout(15_000), c);

const PAGE_PROPS: Record<string, Record<string, string | boolean>[]> = {
  pipeline: [{ emptyStates: true }],
  overview: [{ clock: "after windows" }],
  agreement: [{ clock: "after windows" }],
  payments: [{ payPage: "pending" }, { payPage: "cleared by bank" }, { payPage: "cleared by card" }, { language: "Español" }],
};

test.describe.configure({ mode: "default" });
for (const b of A7B_BOARDS) {
  if (CFG.only && !new RegExp(CFG.only).test(b.slug)) continue;
  test(`matrix ${b.slug} ${W}`, async ({ browser, baseURL }) => {
    test.setTimeout(3 * 3600_000);
    if (!DIR || !existsSync(join(DIR, "support.js"))) throw new Error("no design");
    const srv = await serveDesign(DIR);
    const states: { label: string; storage?: Record<string, string>; props?: Record<string, string | boolean> }[] = [];
    for (const v of ["pm", "sales-gabe", "sales-eli", "gc"]) states.push({ label: `viewAs ${v}`, storage: { "rooftec.viewAs": v } });
    for (const p of ["first use", "loading", "unavailable"]) states.push({ label: `panelState ${p}`, props: { panelState: p } });
    states.push({ label: "offline", props: { connection: "offline" } });
    for (const pp of PAGE_PROPS[b.slug] ?? []) states.push({ label: `page ${JSON.stringify(pp)}`, props: pp });
    const bad: string[] = [];
    for (const st of states) {
      const c: Case = { id: "x", board: b.board, app: b.app, width: W, height: H, storage: st.storage, props: st.props };
      let line: string;
      try {
        const errors: string[] = [];
        const dctx = tame(await newCaseContext(browser, c, { fontCss: srv.fontCss }));
        const d = await shoot(dctx, `${srv.base}/${b.board}.dc.html`, READY.design(), { errors, firstScreen: CFG.first, designProps: c.props });
        await dctx.close();
        const actx = tame(await newCaseContext(browser, c));
        const a = await shoot(actx, baseURL + b.app, READY.app(b.board), { errors, firstScreen: CFG.first });
        await actx.close();
        const r = compareImages(decodePng(d), decodePng(a));
        line = `${r.different} px${r.sizeDiffers ? " SIZE" : ""} (${decodePng(a).width}x${decodePng(a).height}) ${errors.join(";")}`;
        if (r.different || r.sizeDiffers || errors.length) bad.push(`${st.label}: ${line}`);
      } catch (e) {
        line = "ERR " + String((e as Error).message).split("\n")[0];
        bad.push(`${st.label}: ${line}`);
      }
      console.log("did", b.slug, st.label, line);
    }
    console.log(`MATRIX ${b.slug} ${W}x${H}: ${states.length} states, ${bad.length} different`);
    for (const x of bad) console.log("  BAD " + x);
    await srv.close();
  });
}
