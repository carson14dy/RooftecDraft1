// The pages the canvas check suite checks (A3; plan 1.5, gate 2), and what each costs on main. canvas-gate.spec.ts runs
// one block of ten checks per page, one page after the other (workers: 1), in the canvas job of ci.yml.
import type { GatePage } from "./run";

/**
 * A3: the shell template. A4: the Dashboard inside the real office frame (app/shell/), where its shell controls are the
 * frame's own; the shell template goes through the same frame since A4. Each screen task adds its page here.
 *
 * The CI minutes (tests/visual/README.md, "Depth, and the CI minutes"): a page crawled at depth full took 13.3 and 14.1
 * minutes for the shell template and 7.9 for the Dashboard on 2 cores, and the canvas job (its own job since ci-main-dedupe) is capped at 30
 * minutes with npm ci and the build inside it. So only the shell template crawls at depth full, on a pull request and on main alike; the
 * Dashboard stays at depth top there too (`depth: "top"`), and so do the Closeout tab (A6), Reports and Settings (A7a). A second full-depth page needs a raised
 * `timeout-minutes` with its budget first (tests/unit/visual-gate.test.ts holds the count).
 */
export const PAGES: GatePage[] = [
  { board: "_Shell", path: "/shell" },
  { board: "Artboard-brj7", path: "/", depth: "top" },
  // A6: a project page under the project frame (app/shell/ProjectFrame.tsx), the Closeout tab of P-1032, at depth top
  // on main too (the frame's More menu, tabs and track are its own controls) until A7b wires the project pages.
  { board: "Project-Closeout", path: "/projects/P-1032/closeout", depth: "top" },
  // A7a: Reports and Settings, at depth top on main too (their sections, panes, sheets and popovers are their own
  // controls, opened at top); a full-depth crawl of a second page waits for a raised visual-job cap.
  { board: "Reports", path: "/reports", depth: "top" },
  { board: "Settings", path: "/settings", depth: "top" },
  // A7c: Maps, Canvass and Pricebook, at depth top on main too (their tabs, map tools, sheets and lists are their own
  // controls, opened at top); a full-depth crawl of another page waits for a raised visual-job cap.
  { board: "Maps", path: "/maps", depth: "top" },
  { board: "Canvass", path: "/canvass", depth: "top" },
  { board: "Pricebook", path: "/pricebook", depth: "top" },
];

/** The pages the canvas job crawls at depth full (pull request and main): the ones its 30 minutes are budgeted for. */
export const FULL_ON_MAIN = PAGES.filter((p) => p.depth !== "top").map((p) => p.board);
