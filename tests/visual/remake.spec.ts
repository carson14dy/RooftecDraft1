// The re-make of the reference pictures (A3; plan 1.5; README.md). Run only through tools/port/render-canvas.mjs,
// which checks design-ref/ and the pinned design, makes the render folder outside the repository and sets the
// variables below. Without them this file refuses: a session without design-ref/ never guesses a reference picture.
//
// For each case: the pinned design file is rendered with the design tool's own runtime, and the app's page is
// rendered beside it, both through capture.ts in this one browser. The app must equal the design with 0 different
// pixels before anything is written (the Done-when of A3). Mode "write" writes the pictures (each compressed with oxipng, losslessly) and the manifest; mode
// "check" writes nothing and fails when a committed picture is not what the design renders now. A case that differs is
// taken again, both sides on fresh page loads, at most twice (FRESH_RETRIES in capture.ts), each differing try printed.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

// @ts-expect-error: plain JavaScript module without type declarations
import { compressPng, findOxipng } from "../../scripts/pictures-compress.mjs";

import { CASES, freshTries, newCaseContext, PINNED, READY, shoot, tryNote } from "./capture";
import { serveDesign } from "./design-server";
import { GOLDENS_DIR, MANIFEST, type Manifest, sha256 } from "./goldens";
import { compareImages, decodePng } from "./png";

const DIR = process.env.ROOFTEC_DESIGN_RENDER;
const MODE = process.env.ROOFTEC_REMAKE_MODE;
const REPLACE = process.env.ROOFTEC_REMAKE_REPLACE === "1";

// Every case runs and reports: a failed case does not stop the rest, as serial mode did. The cases still run in order
// in one worker, and the manifest is written only when every case passed.
test.describe.configure({ mode: "default" });

test.beforeAll(() => {
  if (!DIR || !existsSync(join(DIR, "support.js")) || (MODE !== "write" && MODE !== "check")) {
    throw new Error("refused: the reference pictures are re-made only through node tools/port/render-canvas.mjs, which needs design-ref/ (tests/visual/README.md)");
  }
});

const made: Manifest["pictures"] = {};

for (const c of CASES) {
  test(`${c.id}: ${c.board} rendered from the pinned design, and the app's ${c.app} equal to it`, async ({ browser, baseURL }, info) => {
    const srv = await serveDesign(DIR!);
    try {
      const errors: string[] = [];
      const file = `${c.id}.png`;
      const path = join(GOLDENS_DIR, file);
      if (MODE === "check") expect(existsSync(path), `${file} is committed`).toBe(true);
      // The committed picture the design must equal: in check mode, and in a write without --replace (which refuses a
      // picture that differs, so a differing try is taken again before it refuses).
      const committed = existsSync(path) && (MODE === "check" || !REPLACE) ? decodePng(readFileSync(path)) : null;
      // Both sides are taken again on fresh page loads when either comparison differs, at most FRESH_RETRIES times
      // (capture.ts): a page load that rasters the schedule's sticky rows usually passes on the next, not always. Every
      // try that differed is printed with its pixel counts; a real difference differs on every try and fails.
      const tries = await freshTries(
        async () => {
          const dctx = await newCaseContext(browser, c, { fontCss: srv.fontCss });
          const design = await shoot(dctx, `${srv.base}/${c.board}.dc.html${c.designHash ?? ""}`, READY.design(), { errors, steps: c.steps, shows: c.shows, firstScreen: c.firstScreen, designProps: c.props });
          await dctx.close();
          const actx = await newCaseContext(browser, c);
          const app = await shoot(actx, baseURL + c.app, READY.app(c.board), { errors, steps: c.steps, shows: c.shows, firstScreen: c.firstScreen });
          await actx.close();
          const vsApp = compareImages(decodePng(design), decodePng(app)).different;
          const vsCommitted = committed ? compareImages(committed, decodePng(design)).different : 0;
          return { different: vsApp + vsCommitted, says: `the app against the design ${vsApp} different pixels${committed ? `, the committed picture against the design ${vsCommitted}` : ""}`, design, vsApp, vsCommitted };
        },
        (n, t) => {
          const say = tryNote(c.id, n, t);
          info.annotations.push({ type: "retry", description: say });
          console.log(`re-make ${say}`);
        },
      );
      const { design, vsApp, vsCommitted } = tries[tries.length - 1]!;
      expect(errors, "page errors").toEqual([]);
      console.log(`re-make ${c.id}: the app against the design: ${vsApp} different pixels${tries.length > 1 ? ` on try ${tries.length}` : ""}`);
      expect(vsApp, `${c.id}: the app must equal the design before a reference picture is written`).toBe(0);

      if (MODE === "check") {
        console.log(`re-make check ${c.id}: the committed picture against the design: ${vsCommitted} different pixels`);
        expect(vsCommitted, `${file} is what the pinned design renders now`).toBe(0);
        return;
      }
      // A committed picture with the same pixels is kept byte for byte (a re-make adds nothing to the history); one
      // whose pixels differ is replaced only with --replace, after Carson's dated CHANGELOG line.
      let keep: Buffer = design;
      if (existsSync(path)) {
        const old = readFileSync(path);
        const same = compareImages(decodePng(old), decodePng(design));
        if (!same.sizeDiffers && same.different === 0) keep = old;
        else if (!REPLACE) throw new Error(`${file} exists and differs (${same.different} pixels): replacing a reference picture needs Carson's dated CHANGELOG line, then --replace`);
      }
      mkdirSync(GOLDENS_DIR, { recursive: true });
      if (keep === design) {
        // A new picture arrives compressed (oxipng, lossless; scripts/pictures-compress.mjs), and the manifest records
        // the compressed file. Without oxipng nothing is written: never an uncompressed picture.
        const bin = findOxipng();
        if (!bin) throw new Error("oxipng was not found (set OXIPNG or put it on PATH): a new reference picture is written compressed or not at all");
        keep = compressPng(design, bin);
        writeFileSync(path, keep);
      }
      made[c.id] = {
        file,
        board: c.board,
        width: c.width,
        height: c.height,
        pictureHeight: decodePng(keep).height,
        sha256: sha256(keep),
        bytes: keep.length,
        design: sha256(readFileSync(join(DIR!, `${c.board}.dc.html`))),
      };
    } finally {
      await srv.close();
    }
  });
}

test.afterAll(({ browser }) => {
  if (MODE !== "write" || Object.keys(made).length !== CASES.length) return;
  const manifest: Manifest = {
    about:
      "What made each reference picture (A3; tests/visual/README.md). Written by node tools/port/render-canvas.mjs; do not edit. The pictures are rendered from design/canvas/v1 with the design tool's runtime from design-ref/ (not in the repository; its SHA-256 is recorded here), in the pinned image and browser below.",
    made: new Date().toISOString().slice(0, 10),
    image: PINNED.image,
    playwright: PINNED.playwright,
    browser: browser.version(),
    runtime: { "support.js": process.env.ROOFTEC_RUNTIME_SHA ?? "", motion: process.env.ROOFTEC_MOTION_SHA ?? "" },
    pictures: made,
  };
  writeFileSync(MANIFEST, JSON.stringify(manifest, null, 1) + "\n");
});
