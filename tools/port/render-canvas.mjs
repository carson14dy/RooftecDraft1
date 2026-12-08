// render-canvas: re-makes the pixel gate's reference pictures from the pinned design (A3; plan 1.5;
// tests/visual/README.md).
//
//   node tools/port/render-canvas.mjs            write the pictures that are missing, and the manifest
//   node tools/port/render-canvas.mjs --check    write nothing: each committed picture must be what the design renders
//   node tools/port/render-canvas.mjs --replace  also replace pictures that differ (needs Carson's dated CHANGELOG line)
//   node tools/port/render-canvas.mjs --only=<regex>  run only the cases whose names match (A7b: a task's own cases; the
//                                                    manifest is written only by a run of every case)
//
// The pictures are rendered with the design tool's own runtime (support.js), which is not ours and is never committed,
// built or shipped. It lives in design-ref/ at the repository root (git- and docker-ignored), which Carson holds and
// hands to a session for a re-make. Without design-ref/ this tool refuses and changes nothing: it never guesses.
//
// It runs in the pinned browser image (tests/visual/capture.ts, PINNED.image), as the CI gate does: inside that image
// it runs directly; elsewhere it starts itself in the image with docker, with the repository mounted.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { findOxipng } from "../../scripts/pictures-compress.mjs";
import { LOGO_SHA256, MOTION_BLOB } from "./verify-canvas.mjs";

const repo = fileURLToPath(new URL("../..", import.meta.url));
const PIN = join(repo, "design/canvas/v1");
/** design-ref/ at the repository root; ROOFTEC_DESIGN_REF points elsewhere (the unit test uses it to see the refusal). */
const REF = process.env.ROOFTEC_DESIGN_REF || join(repo, "design-ref");
const LOGO_BLOB = "4a5ddff1fc643e250a559e7b463dcc22";
const MOTION_ID = MOTION_BLOB.replace("/_blob/", "");
/** The pinned image: the same string as PINNED.image in tests/visual/capture.ts (a unit test keeps them equal). */
export const IMAGE = "mcr.microsoft.com/playwright:v1.63.0-noble@sha256:eff16c30e6f3f4af0a03fa4b706120d5e9b0891c344a27d64559aff5900a4a27";

const sha256 = (b) => createHash("sha256").update(b).digest("hex");

/** What is missing from design-ref/, as a list of plain sentences; empty when the folder is complete. */
export function refProblems(dir = REF) {
  const out = [];
  if (!existsSync(dir)) return [`design-ref/ is not here (${dir})`];
  if (!existsSync(join(dir, "support.js"))) out.push("design-ref/support.js (the design tool's runtime) is missing");
  if (!existsSync(join(dir, "_blob", MOTION_ID))) out.push(`design-ref/_blob/${MOTION_ID} (the design's Motion script) is missing`);
  return out;
}

/** The pinned design's files against its SHA256SUMS; a list of problems, empty when every hash matches. */
export function pinProblems(dir = PIN) {
  const out = [];
  for (const line of readFileSync(join(dir, "SHA256SUMS"), "utf8").split("\n").filter(Boolean)) {
    const [want, name] = line.split(/\s+\*?/);
    if (!existsSync(join(dir, name))) out.push(`${name} is missing`);
    else if (sha256(readFileSync(join(dir, name))) !== want) out.push(`${name} does not match SHA256SUMS`);
  }
  return out;
}

function inImage() {
  return process.env.PLAYWRIGHT_BROWSERS_PATH === "/ms-playwright" && existsSync("/ms-playwright") && process.env.ROOFTEC_IN_IMAGE === "1";
}

function main(argv) {
  const check = argv.includes("--check");
  const replace = argv.includes("--replace");
  const missing = refProblems();
  if (missing.length) {
    console.error("render-canvas: refused. The reference pictures are rendered with the design tool's own runtime, which is kept in design-ref/ and never in git.");
    for (const m of missing) console.error("  - " + m);
    console.error("Carson holds design-ref/; ask him for it (tests/visual/README.md). Nothing was rendered or written.");
    return 1;
  }
  const pin = pinProblems();
  if (pin.length) {
    console.error("render-canvas: refused. The pinned design does not match its SHA256SUMS:");
    for (const m of pin) console.error("  - " + m);
    return 1;
  }
  if (sha256(readFileSync(join(repo, "public/brand/rooftec-logo.png"))) !== LOGO_SHA256) {
    console.error("render-canvas: refused. public/brand/rooftec-logo.png is not the design's logo.");
    return 1;
  }

  // A re-make writes compressed pictures (oxipng, lossless), so oxipng must be there before anything is rendered; with
  // --check nothing is written and it is not needed.
  const oxipng = findOxipng();
  if (!check && !oxipng) {
    console.error("render-canvas: refused. oxipng was not found; set OXIPNG to its path or put it on PATH (a development tool, THIRD_PARTY_NOTICES.md). New pictures are written compressed or not at all. Nothing was rendered or written.");
    return 1;
  }

  if (oxipng && !check && !inImage() && realpathSync(oxipng).includes(":")) {
    console.error(`render-canvas: refused. The oxipng path "${realpathSync(oxipng)}" contains ":", which breaks the Docker -v mount. Copy oxipng to a path without ":" and set OXIPNG. Nothing was rendered or written.`);
    return 1;
  }

  if (!inImage()) {
    // Start this tool again inside the pinned image, with the repository mounted where it is.
    // design-ref/ may be a link to a folder outside the repository (a worktree's link to the main checkout's): that
    // folder is mounted read-only at its own path too, so the link resolves inside the image.
    const mounts = ["-v", `${repo}:${repo}`];
    const real = realpathSync(REF);
    const rel = relative(realpathSync(repo), real);
    if (rel.startsWith("..") || rel === real) mounts.push("-v", `${real}:${real}:ro`);
    // oxipng is mounted read-only at its own path, so it runs inside the image too.
    if (oxipng && !check) mounts.push("-v", `${realpathSync(oxipng)}:${realpathSync(oxipng)}:ro`);
    // Before anything is rendered: the host's oxipng must run inside the image, or no picture or manifest is written.
    if (oxipng && !check) {
      const o = realpathSync(oxipng);
      const v = spawnSync("docker", ["run", "--rm", "-v", `${o}:${o}:ro`, IMAGE, o, "--version"], { stdio: "pipe" });
      if (v.error || v.status !== 0) {
        console.error(`render-canvas: refused. oxipng (${o}) did not run inside ${IMAGE} (\`oxipng --version\` did not exit 0${v.error ? ": " + v.error.message : ""}). Likely cause: the host binary is not runnable in the Linux image (wrong OS or glibc); use a static musl build. Nothing was rendered or written.`);
        return 1;
      }
    }
    console.log(`render-canvas: running in ${IMAGE}`);
    const r = spawnSync(
      "docker",
      ["run", "--rm", "--ipc=host", "-e", "ROOFTEC_IN_IMAGE=1", ...(oxipng && !check ? ["-e", `OXIPNG=${realpathSync(oxipng)}`] : []), ...mounts, "-w", repo, IMAGE, "node", "tools/port/render-canvas.mjs", ...argv],
      { stdio: "inherit" },
    );
    if (r.error) {
      console.error(`render-canvas: refused. Docker could not start the pinned image (${r.error.message}); the pictures are made only in ${IMAGE}.`);
      return 1;
    }
    return r.status ?? 1;
  }

  // The sample test build the app side is shot from.
  let r = spawnSync(process.execPath, ["scripts/sample.mjs", "build"], { cwd: repo, stdio: "inherit" });
  if (r.status !== 0) return r.status ?? 1;

  // The render folder: a temporary copy outside the repository, removed afterwards.
  const dir = mkdtempSync(join(tmpdir(), "rooftec-design-render-"));
  try {
    for (const f of readdirSync(PIN).filter((f) => f.endsWith(".dc.html"))) copyFileSync(join(PIN, f), join(dir, f));
    copyFileSync(join(REF, "support.js"), join(dir, "support.js"));
    mkdirSync(join(dir, "_blob"));
    copyFileSync(join(REF, "_blob", MOTION_ID), join(dir, "_blob", MOTION_ID));
    copyFileSync(join(repo, "public/brand/rooftec-logo.png"), join(dir, "_blob", LOGO_BLOB));
    const env = {
      ...process.env,
      ROOFTEC_DESIGN_RENDER: dir,
      ROOFTEC_REMAKE_MODE: check ? "check" : "write",
      ROOFTEC_REMAKE_REPLACE: replace ? "1" : "0",
      ROOFTEC_RUNTIME_SHA: sha256(readFileSync(join(REF, "support.js"))),
      ROOFTEC_MOTION_SHA: sha256(readFileSync(join(REF, "_blob", MOTION_ID))),
    };
    const only = argv.find((a) => a.startsWith("--only="))?.slice("--only=".length);
    const pwArgs = ["node_modules/@playwright/test/cli.js", "test", "-c", "tests/visual/playwright.config.ts", "--project=remake", ...(only ? ["--grep", only] : [])];
    r = spawnSync(process.execPath, pwArgs, { cwd: repo, env, stdio: "inherit" });
    if (r.status === 0 && !check && !only) console.log("render-canvas: pictures and manifest written to tests/visual/goldens/. A changed picture needs Carson's dated CHANGELOG line (plan 1.5).");
    return r.status ?? 1;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exit(main(process.argv.slice(2)));
