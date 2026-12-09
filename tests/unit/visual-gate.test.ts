// A3 (plan 1.5): the pixel gate's own parts, without a browser.
// - The comparator counts with zero tolerance: one colour step in one channel of one pixel is a difference.
// - The size check: the reference pictures stay under 60 MB in total, and the check fails above it.
// - The reference pictures are the files the manifest records, made in the pinned image, at their case's size.
// - allowed-differences.md has no line yet (the first is A41's data-credit line), and a line without Carson's dated
//   words is refused.
// - The re-make refuses without design-ref/, and design-ref/ never reaches git, a Docker build or the app.
// - The word list of the canvas checks reads as the canvas build read it.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// @ts-expect-error: plain JavaScript module without type declarations
import { IMAGE, pinProblems, refProblems } from "../../tools/port/render-canvas.mjs";
import { FULL_ON_MAIN, PAGES } from "../e2e/canvas-gate/pages";
import { depthFrom, pageDepth, readWords, wordHits } from "../e2e/canvas-gate/run";
import { CASES, FRESH_RETRIES, freshTries, PINNED, tryNote } from "../visual/capture";
import { ALLOWED, GOLDENS_DIR, goldenFiles, masksFor, parseAllowed, readManifest, sha256, SIZE_CAP, sizeCheck } from "../visual/goldens";
import { compareImages, decodePng, encodePng, type Image } from "../visual/png";

/** The tests that decode every full-page picture (about 35 PNGs) take 2.6 to 2.9 s alone and over 5 s on a busy
 * machine; they get their own limit so a loaded CI runner does not fail them at the 5 s default. */
const SLOW_MS = 30_000;

const ROOT = process.cwd();

function solid(width: number, height: number, rgba: [number, number, number, number]): Image {
  const data = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) data.set(rgba, i * 4);
  return { width, height, data };
}

describe("the comparator (zero tolerance)", () => {
  it("a picture equals itself, through PNG and back", () => {
    const img = solid(7, 5, [15, 27, 42, 255]);
    img.data.set([255, 0, 0, 255], 4 * 12);
    const back = decodePng(encodePng(img));
    expect(back).toEqual(img);
    expect(compareImages(img, back).different).toBe(0);
  });

  it("one step in one channel of one pixel is one different pixel", () => {
    const a = solid(10, 10, [15, 27, 42, 255]);
    const b = solid(10, 10, [15, 27, 42, 255]);
    b.data[4 * 37 + 2] = 43;
    const cmp = compareImages(a, b);
    expect(cmp.different).toBe(1);
    expect(cmp.diff!.data.subarray(4 * 37, 4 * 38)).toEqual(Buffer.from([255, 0, 255, 255]));
  });

  it("a different size differs everywhere; a box from an allowed line is left out of the count", () => {
    expect(compareImages(solid(4, 4, [0, 0, 0, 255]), solid(4, 5, [0, 0, 0, 255]))).toMatchObject({ sizeDiffers: true, different: 20 });
    const a = solid(10, 10, [0, 0, 0, 255]);
    const b = solid(10, 10, [0, 0, 0, 255]);
    b.data[4 * (2 * 10 + 3)] = 1;
    b.data[4 * (8 * 10 + 8)] = 1;
    expect(compareImages(a, b, [{ x: 3, y: 2, w: 1, h: 1 }])).toMatchObject({ different: 1, masked: 1 });
  });

  it("reads the browser's own screenshots (RGB and RGBA), and refuses what it does not read", () => {
    const manifest = readManifest();
    for (const c of CASES) {
      const img = decodePng(readFileSync(join(GOLDENS_DIR, `${c.id}.png`)));
      // Full-page pictures: the case's width, and the whole page's height, never less than one screen.
      expect([img.width, img.height], c.id).toEqual([c.width, manifest.pictures[c.id]!.pictureHeight]);
      expect(img.height, c.id).toBeGreaterThanOrEqual(c.height);
    }
    expect(() => decodePng(Buffer.from("not a png"))).toThrow("not a PNG file");
  }, SLOW_MS);
});

describe("the reference pictures (tests/visual/goldens)", () => {
  const manifest = readManifest();

  it("stay under the 60 MB cap", () => {
    const r = sizeCheck(goldenFiles());
    expect(r.ok, r.message).toBe(true);
    expect(r.total).toBeLessThan(SIZE_CAP);
  });

  it("counts the files in a subfolder of the goldens folder too (a picture cannot hide from the cap or the manifest)", () => {
    const dir = mkdtempSync(join(tmpdir(), "goldens-"));
    try {
      writeFileSync(join(dir, "a.png"), Buffer.alloc(3));
      mkdirSync(join(dir, "sub", "deeper"), { recursive: true });
      writeFileSync(join(dir, "sub", "b.png"), Buffer.alloc(5));
      writeFileSync(join(dir, "sub", "deeper", "c.png"), Buffer.alloc(7));
      expect(goldenFiles(dir)).toEqual([
        { name: "a.png", bytes: 3 },
        { name: "sub/b.png", bytes: 5 },
        { name: "sub/deeper/c.png", bytes: 7 },
      ]);
      expect(sizeCheck(goldenFiles(dir)).total).toBe(15);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("the size check fails above the cap", () => {
    expect(sizeCheck([{ name: "a.png", bytes: SIZE_CAP }]).ok).toBe(true);
    const over = sizeCheck([
      { name: "a.png", bytes: SIZE_CAP },
      { name: "b.png", bytes: 1 },
    ]);
    expect(over.ok).toBe(false);
    expect(over.message).toContain("over the 60.00 MB cap");
  });

  it("are exactly the manifest's pictures, one per case, each with its recorded hash", () => {
    const pngs = goldenFiles().map((f) => f.name).filter((n) => n.endsWith(".png")).sort();
    expect(pngs).toEqual(CASES.map((c) => `${c.id}.png`).sort());
    expect(goldenFiles().map((f) => f.name).filter((n) => !n.endsWith(".png"))).toEqual(["manifest.json"]);
    for (const c of CASES) {
      const e = manifest.pictures[c.id]!;
      expect(e, c.id).toMatchObject({ file: `${c.id}.png`, board: c.board, width: c.width, height: c.height });
      const bytes = readFileSync(join(GOLDENS_DIR, e.file));
      expect(sha256(bytes), c.id).toBe(e.sha256);
      expect(bytes.length, c.id).toBe(e.bytes);
      // Rendered from the pinned design file as it is now.
      expect(e.design, c.id).toBe(sha256(readFileSync(join(ROOT, "design/canvas/v1", `${c.board}.dc.html`))));
    }
  });

  it("cover the office frame (A4): the Dashboard open, collapsed and on a phone, three different pictures", () => {
    const ids = ["dashboard-1440x900", "dashboard-collapsed-1440x900", "dashboard-390x844"];
    for (const id of ids) expect(CASES.find((c) => c.id === id), id).toMatchObject({ board: "Artboard-brj7", app: "/" });
    expect(CASES.find((c) => c.id === "dashboard-collapsed-1440x900")!.storage).toEqual({ "rooftec.side": "closed" });
    expect(new Set(ids.map((id) => manifest.pictures[id]!.sha256)).size).toBe(3);
  });

  it("cover the shell's popups (A5): about 30 popup states, P-01 to P-14 among them, each picture different", () => {
    const pops = CASES.filter((c) => c.id.startsWith("popup-"));
    expect(pops.length).toBeGreaterThanOrEqual(30);
    for (const c of pops) expect(c.steps?.length, `${c.id} opens something`).toBeGreaterThan(0);
    for (const n of ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12", "13", "14"]) {
      expect(pops.some((c) => c.id.startsWith(`popup-p${n}`)), `P-${n} has a picture`).toBe(true);
    }
    const hashes = [...pops, ...CASES.filter((c) => c.id.startsWith("dashboard-"))].map((c) => manifest.pictures[c.id]!.sha256);
    expect(new Set(hashes).size, "no two popup states draw the same picture, and none is the closed Dashboard").toBe(hashes.length);
  });

  it("show their popup open (A5): each case names what must be on screen, and each picture is far from the closed page", () => {
    const pops = CASES.filter((c) => c.id.startsWith("popup-"));
    // shoot() fails a case whose `shows` is not wholly on screen in the viewport picture, on both sides.
    for (const c of pops) expect(c.shows, `${c.id} names what it shows`).toMatch(/data-sh-pop="[A-Za-z0-9-]+"|#rt-pop|\.sh-toast/);
    // A popup changes far more than its button's focus ring: P-09, P-21 and P-22 once passed as the closed Dashboard
    // with only the focused button changed (5,155, 346 and 216 pixels). The smallest open popup changes 35,725.
    const MIN = 10_000;
    const pic = (id: string) => decodePng(readFileSync(join(GOLDENS_DIR, manifest.pictures[id]!.file)));
    const closed = ["dashboard-1440x900", "dashboard-390x844"].map(pic);
    const byRole = new Map<string, Image[]>();
    for (const c of pops) {
      const img = pic(c.id);
      const same = closed.find((b) => b.width === img.width && b.height === img.height);
      if (same) {
        expect(compareImages(same, img).different, `${c.id} against the closed Dashboard`).toBeGreaterThan(MIN);
        continue;
      }
      // A role's view (View as) has no closed picture: its popups must differ from each other as much.
      const role = c.storage?.["rooftec.viewAs"] ?? c.id;
      for (const other of byRole.get(role) ?? []) expect(compareImages(other, img).different, `${c.id} against the other ${role} popups`).toBeGreaterThan(MIN);
      byRole.set(role, [...(byRole.get(role) ?? []), img]);
    }
  }, SLOW_MS);

  it("cover the kit (A6): the shell template's kit states and the project frame on a project page at both sizes", () => {
    const kits = CASES.filter((c) => c.id.startsWith("kit-"));
    for (const c of kits) {
      expect(c, c.id).toMatchObject({ board: "_Shell", app: "/shell", firstScreen: true });
      // A kit state is opened by a press (steps) or set from outside by the board's tweak props (the panel states).
      expect((c.steps?.length ?? 0) + Object.keys(c.props ?? {}).length, `${c.id} opens something or sets a state`).toBeGreaterThan(0);
      expect(c.shows, `${c.id} names what it shows`).toBeTruthy();
    }
    // The kit pieces the shell template opens with a press: the chip's popover (K1), one create per tap (K5), the
    // reason dialog and its required reason (K6), the evidence sheet (K7), the send sheet and the hand-off (K8), the
    // two toasts (K13), and the project frame switched on with its More menu open.
    // two toasts (K13), and the project frame switched on with its More menu open. Set by the tweak props: the panel
    // states (K2: unavailable at both sizes, loading, first use), offline at both sizes (K3) and the stale alert (K4).
    // The map's zoom clearing its status message (K17), and the permission panel alone (K15) on Reports.
    for (const k of ["k1-", "k2-unavailable", "k2-unavailable-390x844", "k2-loading", "k2-first-use", "k3-offline", "k3-offline-390x844", "k4-stale", "k4-keep-mine", "k5-", "k6-reason", "k6-reason-required", "k7-", "k8-send", "k8-hand-off", "k13-undo", "k13-recorded", "k17-zoom-clears", "frame-more"]) {
      expect(kits.some((c) => c.id.startsWith(`kit-${k}`)), k).toBe(true);
    }
    expect(CASES.find((c) => c.id === "perm-reports-gc"), "K15").toMatchObject({ board: "Reports", storage: { "rooftec.viewAs": "gc" }, shows: ".kit-perm", firstScreen: true });
    const frames = CASES.filter((c) => c.id.startsWith("project-"));
    expect(frames.map((c) => [c.width, c.height]).sort()).toEqual([[1440, 900], [390, 844]]);
    for (const c of frames) expect(c.shows, c.id).toMatch(/\.kit-fr/);
    // Each kit state differs from the closed shell template's first screen, and from every other kit state. A toast
    // (K13) and the offline pill with its "As of" line (K3, 6,784 pixels at 1440) are small: 1,000 pixels for them.
    const MIN = 10_000;
    const pic = (id: string) => decodePng(readFileSync(join(GOLDENS_DIR, manifest.pictures[id]!.file)));
    const top = (img: Image, h: number): Image => ({ width: img.width, height: h, data: img.data.subarray(0, img.width * h * 4) });
    const closed = ["shell-1440x900", "shell-390x844"].map((id) => pic(id));
    const seen: [string, Image][] = [];
    for (const c of kits) {
      const img = pic(c.id);
      expect([img.width, img.height], c.id).toEqual([c.width, c.height]);
      const base = closed.find((b) => b.width === img.width)!;
      expect(compareImages(top(base, img.height), img).different, `${c.id} against the closed shell template`).toBeGreaterThan(/^kit-k(13|3)-/.test(c.id) ? 1_000 : MIN);
      for (const [id, o] of seen) if (o.width === img.width) expect(compareImages(o, img).different, `${c.id} against ${id}`).toBeGreaterThan(0);
      seen.push([c.id, img]);
    }
  }, SLOW_MS);

  it("cover A7a: Reports and Settings whole as the Owner, and the role views, the empty company, the panel states, the Week view, the sections and the panes", () => {
    const by = (id: string) => CASES.find((c) => c.id === id);
    // The plain artboards, whole, at both sizes, as the Owner (the Dashboard's since A4).
    for (const [id, board, app] of [
      ["dashboard-1440x900", "Artboard-brj7", "/"],
      ["dashboard-390x844", "Artboard-brj7", "/"],
      ["reports-1440x900", "Reports", "/reports"],
      ["reports-390x844", "Reports", "/reports"],
      ["settings-1440x900", "Settings", "/settings"],
      ["settings-390x844", "Settings", "/settings"],
    ]) {
      const c = by(id!);
      expect(c, id).toMatchObject({ board, app });
      expect([c!.firstScreen, c!.storage, c!.props, c!.steps], `${id} is the plain page, whole`).toEqual([undefined, undefined, undefined, undefined]);
    }
    const a7a = CASES.filter((c) => /^(dashboard|reports|settings)-/.test(c.id) && c.firstScreen);
    // Every extra view is the first screen only (the cap: open question in docs/tasks/A7a.md).
    expect(a7a.length).toBeGreaterThanOrEqual(40);
    // Each role the access table names, on each page (Reports as the General contractor is A6's permission panel).
    for (const board of ["Artboard-brj7", "Reports", "Settings"]) {
      const roles = new Set(a7a.filter((c) => c.board === board).map((c) => c.storage?.["rooftec.viewAs"]).filter(Boolean));
      if (board === "Reports") roles.add(by("perm-reports-gc")!.storage!["rooftec.viewAs"]);
      expect([...roles].sort(), board).toEqual(["gc", "pm", "sales-eli", "sales-gabe"]);
      // The empty company and the panel states, where the page draws them.
      const states = new Set(a7a.filter((c) => c.board === board).map((c) => c.props?.panelState ?? c.props?.connection).filter(Boolean));
      expect([...states].sort(), board).toEqual(["first use", "loading", "offline", "unavailable"]);
    }
    // Reports' six sections and Settings' fifteen panes: each at the address that opens it, its hash on the design.
    const secs = a7a.filter((c) => c.board === "Reports" && c.designHash && !c.props && !c.storage).map((c) => c.designHash);
    expect(secs.sort()).toEqual(["#canvass", "#exports", "#margin", "#quality", "#receivables"]);
    for (const c of a7a.filter((c) => c.board === "Reports" && c.designHash)) expect(c.app, c.id).toBe(`/reports${c.designHash}`);
    const panes = a7a.filter((c) => c.board === "Settings" && c.designHash && !c.props && c.width === 1440);
    expect(panes).toHaveLength(14);
    // At 390 wide, a pane past the pane strip's first view (the strip scrolled to its button: A7a's one difference).
    expect(by("settings-profile-390x844")).toMatchObject({ app: "/settings/profile", designHash: "#profile", width: 390, firstScreen: true, shows: '.pg-nav button[aria-current="page"]:has-text("Your profile")' });
    // Reports' sections as Sales beyond Paperwork dates: their own first replies, and a section only the Owner reads.
    expect(by("reports-quality-gabe-1440x900")).toMatchObject({ app: "/reports#quality", designHash: "#quality", storage: { "rooftec.viewAs": "sales-gabe" }, shows: ".pg-mine h3" });
    expect(by("reports-margin-gabe-1440x900")).toMatchObject({ app: "/reports#margin", designHash: "#margin", storage: { "rooftec.viewAs": "sales-gabe" } });
    expect(by("reports-margin-gabe-1440x900")!.shows).toContain("Owner only.");
    // Every first-screen case names what must be on screen, so a state that failed on both sides cannot pass as the plain page.
    for (const c of a7a) expect(c.shows, `${c.id} names what it shows`).toBeTruthy();
    for (const c of a7a.filter((c) => c.board === "Settings" && c.designHash)) expect(c.app, c.id).toBe(`/settings/${c.designHash!.slice(1)}`);
    expect(by("dashboard-week-1440x900")!.storage).toEqual({ "rooftec.dash.view": "week" });
    // No two A7a pictures are the same picture.
    const hashes = CASES.filter((c) => /^(reports|settings)-/.test(c.id) || a7a.includes(c)).map((c) => manifest.pictures[c.id]!.sha256);
    expect(new Set(hashes).size).toBe(hashes.length);
  });

  it("were made in the pinned image, with the Playwright release package.json pins; the re-make uses the same image", () => {
    expect(manifest.image).toBe(PINNED.image);
    expect(IMAGE).toBe(PINNED.image);
    expect(manifest.playwright).toBe(PINNED.playwright);
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { devDependencies: Record<string, string> };
    expect(pkg.devDependencies["@playwright/test"]).toBe(PINNED.playwright);
    expect(manifest.browser).toMatch(/^\d+\.\d+\.\d+\.\d+$/);
    expect(manifest.runtime["support.js"]).toMatch(/^[0-9a-f]{64}$/);
    expect(manifest.runtime.motion).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("allowed-differences.md", () => {
  const text = readFileSync(ALLOWED, "utf8");

  it("starts with no line (the first expected is A41's data-credit line, question 19), and reads cleanly", () => {
    expect(parseAllowed(text)).toEqual({ lines: [], errors: [] });
  });

  it("reads a line with Carson's dated words, and refuses one without", () => {
    const ok = `${text}- \`maps-1440x900\` 220,120,900,640: the live map area with its data credits. Carson, 2026-11-17: "recommended"\n`;
    const r = parseAllowed(ok);
    expect(r.errors).toEqual([]);
    expect(r.lines).toEqual([{ case: "maps-1440x900", box: { x: 220, y: 120, w: 900, h: 640 }, why: "the live map area with its data credits.", date: "2026-11-17", words: "recommended" }]);
    expect(masksFor(r.lines, "maps-1440x900")).toEqual([{ x: 220, y: 120, w: 900, h: 640 }]);
    expect(masksFor(r.lines, "shell-1440x900")).toEqual([]);
    expect(parseAllowed(`${text}- \`maps-1440x900\` 220,120,900,640: the live map area.\n`).errors).toHaveLength(1);
  });
});

describe("design-ref/ and the re-make", () => {
  it("the re-make refuses without design-ref/, and names what is missing", () => {
    const dir = mkdtempSync(join(tmpdir(), "design-ref-"));
    try {
      expect(refProblems(join(dir, "nowhere"))).toEqual([`design-ref/ is not here (${join(dir, "nowhere")})`]);
      expect(refProblems(dir)).toEqual(["design-ref/support.js (the design tool's runtime) is missing", "design-ref/_blob/4d93cdca9ad76376d94d45faa457df1b (the design's Motion script) is missing"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("the re-make refuses before rendering when design-ref/ is missing (the command line), and writes nothing", () => {
    const dir = mkdtempSync(join(tmpdir(), "remake-"));
    const before = goldenFiles().map((f) => sha256(readFileSync(join(GOLDENS_DIR, f.name))));
    try {
      let status = 0;
      let err = "";
      try {
        execFileSync(process.execPath, ["tools/port/render-canvas.mjs"], { cwd: ROOT, env: { ...process.env, ROOFTEC_DESIGN_REF: join(dir, "design-ref") }, encoding: "utf8", stdio: "pipe" });
      } catch (e) {
        const x = e as { status: number; stderr: string };
        status = x.status;
        err = x.stderr;
      }
      expect(status).toBe(1);
      expect(err).toContain("render-canvas: refused");
      expect(err).toContain("Nothing was rendered or written");
      expect(goldenFiles().map((f) => sha256(readFileSync(join(GOLDENS_DIR, f.name))))).toEqual(before);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("the pinned design matches its hashes, so the pictures are made from the pin", () => {
    expect(pinProblems()).toEqual([]);
  });

  it("design-ref/ is ignored by git and by the Docker build, and nothing in the app or the build reads it", () => {
    expect(readFileSync(join(ROOT, ".gitignore"), "utf8").split("\n")).toContain("/design-ref/");
    expect(readFileSync(join(ROOT, ".dockerignore"), "utf8").split("\n")).toContain("design-ref");
    const tracked = execFileSync("git", ["ls-files"], { cwd: ROOT, encoding: "utf8" }).split("\n");
    expect(tracked.filter((f) => f.startsWith("design-ref/") || f.endsWith("support.js"))).toEqual([]);
    let readers = "";
    try {
      readers = execFileSync("git", ["grep", "-l", "-e", "design-ref", "-e", "support\\.js", "--", "app", "server", "draft", "vite.config.ts", "react-router.config.ts", "Dockerfile"], { cwd: ROOT, encoding: "utf8" });
    } catch {
      readers = ""; // git grep exits 1 when nothing matches
    }
    expect(readers).toBe("");
  });
});

describe("the canvas checks' word list (tests/e2e/canvas-gate/words.txt)", () => {
  const words = readWords(readFileSync(join(ROOT, "tests/e2e/canvas-gate/words.txt"), "utf8"));

  it("reads lists A, B and C; list B is stored encoded", () => {
    const by = (l: string) => words.filter((w) => w.list === l).length;
    expect(by("A")).toBeGreaterThan(30);
    expect(by("B")).toBeGreaterThan(30);
    expect(by("C")).toBe(5);
    expect(readFileSync(join(ROOT, "tests/e2e/canvas-gate/words.txt"), "utf8")).toMatch(/^b64:/m);
  });

  it("finds unfinished wording, sets aside an allowed use, and never writes a list B name out", () => {
    expect(wordHits(words, ["Coming soon"]).hits).toHaveLength(1);
    expect(wordHits(words, ["A sample job"]).hits).toHaveLength(1);
    // A7b: the exact phrase "Sample price" is set aside on every page; nothing else with "sample" is.
    expect(wordHits(words, ["Store web listing · Sample price"]).hits).toEqual([]);
    expect(wordHits(words, ["Store web listing · Sample price"]).allowed).toHaveLength(1);
    expect(wordHits(words, ["Sample prices are shown"]).hits).toHaveLength(1);
    expect(wordHits(words, ["Sample price, and a sample job"]).hits).toHaveLength(1);
    expect(wordHits(words, ["Synthetic underlayment"]).hits).toEqual([]);
    expect(wordHits(words, ["Synthetic underlayment"]).allowed).toHaveLength(1);
    expect(wordHits(words, ["(pending counsel)"]).hits).toEqual([]);
    const b = words.find((w) => w.list === "B")!;
    const r = wordHits(words, [`Pay with ${b.term}`]);
    expect(r.hits).toHaveLength(1);
    expect(r.hits[0]).not.toContain(b.term);
    expect(wordHits(words, ["Saturday, November 14 · 10:12 am Central"]).hits).toEqual([]);
  });

  it("the crawl depth is full unless CI asks for the page's own controls only", () => {
    expect(depthFrom(undefined)).toBe("full");
    expect(depthFrom("")).toBe("full");
    expect(depthFrom("full")).toBe("full");
    expect(depthFrom("top")).toBe("top");
  });

  it("a page with depth top stays at top when main asks for full", () => {
    expect(pageDepth({}, "full")).toBe("full");
    expect(pageDepth({}, undefined)).toBe("full");
    expect(pageDepth({}, "top")).toBe("top");
    expect(pageDepth({ depth: "top" }, "full")).toBe("top");
    expect(pageDepth({ depth: "top" }, undefined)).toBe("top");
    expect(pageDepth({ depth: "full" }, "top")).toBe("top");
  });

  // A4 review: the pages run one after the other inside the canvas job's minutes (ci.yml: 30 for three pages, 60 since A7b's twelve), and one page at depth
  // full takes 13.3 to 14.1 minutes on 2 cores (tests/visual/README.md). A second full-depth page needs a raised
  // timeout-minutes with its budget first (tests/unit/ci-workflow.test.ts holds the 60), then this count.
  it("main crawls one page at depth full, the shell template, inside the canvas job's minutes", () => {
    expect(FULL_ON_MAIN).toEqual(["_Shell"]);
    expect(PAGES.map((p) => [p.board, pageDepth(p, "full")])).toEqual([
      ["_Shell", "full"],
      ["Artboard-brj7", "top"],
      ["SignIn", "top"],
      ["Customer-Link", "top"],
      ["Document", "top"],
      ["Project-Closeout", "top"],
      ["Field-Sales", "top"],
      ["Survey2-Crew", "top"],
      ["Canvass-Phone", "top"],
      ["Reports", "top"],
      ["Settings", "top"],
      ["Maps", "top"],
      ["Canvass", "top"],
      ["Pricebook", "top"],
      ["Pipeline", "top"],
      ["Survey2-Project", "top"],
      ["Project-Lead", "top"],
      ["Project-Measure", "top"],
      ["Survey2-Quote", "top"],
      ["Project-Agreement", "top"],
      ["Project-Payments", "top"],
      ["Project-Materials", "top"],
      ["Project-Production", "top"],
      ["Tools", "top"],
      ["TeamHub", "top"],
      ["TeamHub-Customers", "top"],
      ["TeamHub-People", "top"],
      ["CustomerDrawer", "top"],
      ["Index", "top"],
    ]);
  });
});

describe("a case that differs is taken again on a fresh page load (A5, review 3)", () => {
  it("is configured: two retries, used by the gate and by the re-make, each on a new context", () => {
    expect(FRESH_RETRIES).toBe(2);
    for (const spec of ["gate.spec.ts", "remake.spec.ts"]) {
      const src = readFileSync(join(ROOT, "tests/visual", spec), "utf8");
      // The try itself opens a new context and shoots in it, so each retry is a fresh page load.
      expect(src, spec).toMatch(/freshTries\(\s*async \(\) => \{\s*const \w+ = await newCaseContext\(/);
      expect(src, `${spec} prints every try that differed`).toMatch(/tryNote\(c\.id, n, t\)[^]*console\.log\(/);
      expect(src, `${spec} annotates every try that differed`).toMatch(/annotations\.push\(\{ type: "retry"/);
    }
    // Playwright's own retries would start a new worker and lose the re-make's manifest rows: they stay off.
    expect(readFileSync(join(ROOT, "tests/visual/playwright.config.ts"), "utf8")).not.toMatch(/retries/);
  });

  it("a flake passes on the next load and is reported; a real difference fails every try", async () => {
    const notes: string[] = [];
    const flake = [1168, 0];
    const t1 = await freshTries(async (n) => ({ different: flake[n] ?? 0, says: `${flake[n]} px` }), (n, t) => notes.push(tryNote("popup-p07-profile", n, t)));
    expect(t1.map((t) => t.different)).toEqual([1168, 0]);
    expect(notes).toEqual(["popup-p07-profile: try 1 of 3 differed: 1168 px; taken again on a fresh page load (2 left)"]);

    notes.length = 0;
    let loads = 0;
    const t2 = await freshTries(async () => (loads++, { different: 75_683, says: "75683 px" }), (n, t) => notes.push(tryNote("shell-1440x900", n, t)));
    expect(loads).toBe(1 + FRESH_RETRIES);
    expect(t2[t2.length - 1]!.different, "the last try is what the case is judged on").toBe(75_683);
    expect(notes).toHaveLength(3);
    expect(notes[2]).toMatch(/no try left, the case fails$/);

    let once = 0;
    const t3 = await freshTries(async () => (once++, { different: 0, says: "" }), () => notes.push("none"));
    expect([once, t3.length]).toEqual([1, 1]);
  });
});

