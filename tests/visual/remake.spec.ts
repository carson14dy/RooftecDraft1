// The re-make of the reference pictures (A3; plan 1.5; README.md). Run only through tools/port/render-canvas.mjs,
// which checks design-ref/ and the pinned design, makes the render folder outside the repository and sets the
// variables below. Without them this file refuses: a session without design-ref/ never guesses a reference picture.
//
// For each case: the pinned design file is rendered with the design tool's own runtime, and the app's page is
// rendered beside it, both through capture.ts in this one browser. The app must equal the design with 0 different
// pixels before anything is written (the Done-when of A3). Mode "write" writes the pictures and the manifest; mode
// "check" writes nothing and fails when a committed picture is not what the design renders now.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { CASES, newCaseContext, PINNED, READY, shoot } from "./capture";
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
  test(`${c.id}: ${c.board} rendered from the pinned design, and the app's ${c.app} equal to it`, async ({ browser, baseURL }) => {
    const srv = await serveDesign(DIR!);
    try {
      const errors: string[] = [];
      const dctx = await newCaseContext(browser, c, srv.fontCss);
      const design = await shoot(dctx, `${srv.base}/${c.board}.dc.html`, READY.design(), { errors, steps: c.steps, shows: c.shows });
      await dctx.close();
      const actx = await newCaseContext(browser, c);
      const app = await shoot(actx, baseURL + c.app, READY.app(c.board), { errors, steps: c.steps, shows: c.shows });
      await actx.close();
      expect(errors, "page errors").toEqual([]);
      const vsApp = compareImages(decodePng(design), decodePng(app));
      console.log(`re-make ${c.id}: the app against the design: ${vsApp.different} different pixels of ${vsApp.width * vsApp.height}`);
      expect(vsApp.different, `${c.id}: the app must equal the design before a reference picture is written`).toBe(0);

      const file = `${c.id}.png`;
      const path = join(GOLDENS_DIR, file);
      if (MODE === "check") {
        expect(existsSync(path), `${file} is committed`).toBe(true);
        const cmp = compareImages(decodePng(readFileSync(path)), decodePng(design));
        console.log(`re-make check ${c.id}: the committed picture against the design: ${cmp.different} different pixels`);
        expect(cmp.different, `${file} is what the pinned design renders now`).toBe(0);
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
      if (keep === design) writeFileSync(path, design);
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
