// The pixel gate (A3; plan 1.5, gate 1): each case's app page, rendered in the pinned browser with the same fonts, a
// frozen clock and motion off, must equal its committed reference picture with 0 different pixels. Only a box listed
// in allowed-differences.md with Carson's dated line is left out of the count. CI runs this in the pinned image
// (.github/workflows/ci.yml, the visual job); it never needs design-ref/ or the design tool's runtime.
//
// A case that differs is taken again on a fresh page load, at most twice (FRESH_RETRIES in capture.ts), and every try
// that differed is printed with its pixel count: one page load in about a hundred (about 4 in 100 for popup-p09-new-gc)
// rasters the Dashboard schedule's sticky rows differently. A fresh load is usually good again, not always (1 of 10
// retried loads was bad again; README "Whole pages"). A real difference is in every load and still fails.
//
// The self-test proves the gate is not blind: the same page with one colour token moved by one step must fail.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { CASES, freshTries, newCaseContext, PINNED, READY, shoot, tryNote } from "./capture";
import { ALLOWED, GOLDENS_DIR, masksFor, parseAllowed, readManifest, sha256 } from "./goldens";
import { compareImages, decodePng, encodePng } from "./png";

const manifest = readManifest();
const allowed = parseAllowed(readFileSync(ALLOWED, "utf8"));

test("the goldens were made in this browser, and every allowed-differences line is readable", async ({ browser }) => {
  expect(allowed.errors, "allowed-differences.md").toEqual([]);
  expect(manifest.playwright, "the Playwright release the pictures were made with").toBe(PINNED.playwright);
  expect(manifest.image, "the image the pictures were made in").toBe(PINNED.image);
  // A picture made in another browser build would differ for reasons that are not the page: say so by name.
  expect(browser.version(), `the pictures were made in Chromium ${manifest.browser}; this run's browser differs (run the gate in ${PINNED.image})`).toBe(manifest.browser);
  for (const c of CASES) expect(manifest.pictures[c.id], `a reference picture for ${c.id}`).toBeDefined();
});

for (const c of CASES) {
  test(`${c.id}: the app's ${c.app} equals the reference picture of ${c.board} with 0 different pixels`, async ({ browser, baseURL }, info) => {
    const entry = manifest.pictures[c.id]!;
    const golden = readFileSync(join(GOLDENS_DIR, entry.file));
    expect(sha256(golden), `${entry.file} is the picture the manifest records`).toBe(entry.sha256);
    const errors: string[] = [];
    // A case that differs is taken again on a fresh page load, at most FRESH_RETRIES times (capture.ts): a page load
    // that rasters the schedule's sticky rows usually passes on the next, though one retried load was bad again. Every
    // try that differed is printed and annotated with its pixel count; a real difference differs on every try and fails.
    const tries = await freshTries(
      async () => {
        const ctx = await newCaseContext(browser, c);
        const shot = await shoot(ctx, baseURL + c.app, READY.app(c.board), { errors, steps: c.steps, shows: c.shows, firstScreen: c.firstScreen });
        await ctx.close();
        const cmp = compareImages(decodePng(golden), decodePng(shot), masksFor(allowed.lines, c.id));
        return { different: cmp.different, says: `${cmp.different} different pixels against the reference`, cmp, shot };
      },
      (n, t) => {
        const say = tryNote(c.id, n, t);
        info.annotations.push({ type: "retry", description: say });
        console.log(`pixel gate ${say}`);
        const out = info.outputPath();
        mkdirSync(out, { recursive: true });
        writeFileSync(join(out, `${c.id}.try${n + 1}.actual.png`), t.shot);
        if (t.cmp.diff) writeFileSync(join(out, `${c.id}.try${n + 1}.diff.png`), encodePng(t.cmp.diff));
      },
    );
    const { cmp, shot } = tries[tries.length - 1]!;
    expect(errors, "page errors").toEqual([]);
    info.annotations.push({ type: "pixels", description: `${c.id}: ${cmp.different} different, ${cmp.masked} in allowed boxes, ${cmp.width}x${cmp.height}, ${tries.length} ${tries.length === 1 ? "try" : "tries"}` });
    console.log(`pixel gate ${c.id}: ${cmp.different} different pixels (${cmp.masked} in allowed boxes) of ${cmp.width * cmp.height}${tries.length > 1 ? ` on try ${tries.length}; first try ${tries[0]!.different}` : ""}`);
    if (cmp.different) {
      const out = info.outputPath();
      mkdirSync(out, { recursive: true });
      writeFileSync(join(out, `${c.id}.actual.png`), shot);
      if (cmp.diff) writeFileSync(join(out, `${c.id}.diff.png`), encodePng(cmp.diff));
    }
    // The picture is the whole page: a page that grew or shrank fails here, by name, before the pixel count.
    expect(cmp.sizeDiffers, `${c.id}: the full-page picture is ${cmp.width}x${cmp.height}; the reference is ${c.width}x${entry.pictureHeight}`).toBe(false);
    expect(cmp.different, `${c.id}: different pixels (actual and difference pictures in ${info.outputPath()})`).toBe(0);
  });
}

/** One step: the last hex digit of a #RRGGBB colour moved by one (up, or down from F). */
export function oneStep(hex: string): string {
  const last = parseInt(hex.slice(-1), 16);
  return hex.slice(0, -1) + (last === 15 ? last - 1 : last + 1).toString(16).toUpperCase();
}

test("self-test: the shell with --ink moved by one colour step fails the gate", async ({ browser, baseURL }, info) => {
  const c = CASES.find((x) => x.id === "shell-1440x900")!;
  const tokens = readFileSync(new URL("../../app/styles/tokens.css", import.meta.url), "utf8");
  const ink = /--ink:(#[0-9A-Fa-f]{6})\b/.exec(tokens)?.[1];
  expect(ink, "tokens.css declares --ink").toBeDefined();
  const moved = oneStep(ink!);
  const ctx = await newCaseContext(browser, c);
  const shot = await shoot(ctx, baseURL + c.app, READY.app(c.board), {
    tweak: async (page) => {
      await page.addStyleTag({ content: `:root{--ink:${moved}}` });
    },
  });
  await ctx.close();
  const golden = readFileSync(join(GOLDENS_DIR, manifest.pictures[c.id]!.file));
  const cmp = compareImages(decodePng(golden), decodePng(shot));
  info.annotations.push({ type: "self-test", description: `--ink ${ink} to ${moved}: ${cmp.different} different pixels` });
  console.log(`pixel gate self-test: --ink ${ink} to ${moved}: ${cmp.different} different pixels`);
  expect(cmp.different, "a one-step colour change is caught").toBeGreaterThan(0);
});
