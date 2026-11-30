// The pages the canvas check suite checks (A3; plan 1.5, gate 2), and what each costs on main. canvas-gate.spec.ts runs
// one block of ten checks per page, one page after the other (workers: 1), in the visual job of ci.yml.
import type { GatePage } from "./run";

/**
 * A3: the shell template. A4: the Dashboard inside the real office frame (app/shell/), where its shell controls are the
 * frame's own; the shell template goes through the same frame since A4. Each screen task adds its page here.
 *
 * The CI minutes (tests/visual/README.md, "Depth, and the CI minutes"): a page crawled at depth full took 13.3 and 14.1
 * minutes for the shell template and 7.9 for the Dashboard on 2 cores, and the visual job is capped with npm ci, the
 * builds and the pixel gate inside it (30 minutes for three pages; 60 since A7b's twelve). So only the shell template crawls at depth full on main; the
 * Dashboard stays at depth top there too until A7a wires it (`depth: "top"`). A second full-depth page needs a raised
 * `timeout-minutes` with its budget first (tests/unit/visual-gate.test.ts holds the count).
 */
export const PAGES: GatePage[] = [
  { board: "_Shell", path: "/shell" },
  { board: "Artboard-brj7", path: "/", depth: "top" },
  // A6: a project page under the project frame (app/shell/ProjectFrame.tsx), the Closeout tab of P-1032, at depth top
  // on main too (the frame's More menu, tabs and track are its own controls) until A7b wires the project pages.
  { board: "Project-Closeout", path: "/projects/P-1032/closeout", depth: "top" },
  // A7b: the Pipeline and the other eight project pages, each at its design file's own default job, at depth top on main
  // too (the pixel cases of tests/visual/cases-a7b.ts use the same addresses).
  { board: "Pipeline", path: "/pipeline", depth: "top" },
  { board: "Survey2-Project", path: "/projects/P-1039", depth: "top" },
  { board: "Project-Lead", path: "/projects/P-1045", depth: "top" },
  { board: "Project-Measure", path: "/projects/P-1041/measure", depth: "top" },
  { board: "Survey2-Quote", path: "/projects/P-1041/quote", depth: "top" },
  { board: "Project-Agreement", path: "/projects/P-1039/agreement", depth: "top" },
  { board: "Project-Payments", path: "/projects/P-1032/payments", depth: "top" },
  { board: "Project-Materials", path: "/projects/P-1036/materials", depth: "top" },
  { board: "Project-Production", path: "/projects/P-1036/production", depth: "top" },
];

/** The pages main crawls at depth full: the ones the visual job's minutes are budgeted for. */
export const FULL_ON_MAIN = PAGES.filter((p) => p.depth !== "top").map((p) => p.board);
