// The pages the canvas check suite checks (A3; plan 1.5, gate 2), and what each costs on main. canvas-gate.spec.ts runs
// one block of ten checks per page, one page after the other (workers: 1). In CI the canvas job runs in four shards
// (ci-shard, 2026-12-10): shard.ts gives each page to one shard by weight (depth full 10, depth top 1), so a new page here
// lands on the least-loaded shard by itself, and canvas-all proves the shards together crawled every page once.
import type { GatePage } from "./run";

/**
 * A3: the shell template. A4: the Dashboard inside the real office frame (app/shell/), where its shell controls are the
 * frame's own; the shell template goes through the same frame since A4. Each screen task adds its page here.
 *
 * The CI minutes (tests/visual/README.md, "Depth, and the CI minutes"): a page crawled at depth full took 13.3 and 14.1
 * minutes for the shell template and 7.9 for the Dashboard on 2 cores, and the canvas job (its own job since ci-main-dedupe) is capped with npm ci and the build inside it (30 minutes for
 * three pages; 60 since A7b's twelve). So only the shell template crawls at depth full, on a pull request and on main alike; the
 * Dashboard stays at depth top there too (`depth: "top"`), and so do the Closeout tab (A6), Reports and Settings (A7a) and the nine A7b pages. A second full-depth page needs a raised
 * `timeout-minutes` with its budget first (tests/unit/visual-gate.test.ts holds the count).
 */
export const PAGES: GatePage[] = [
  { board: "_Shell", path: "/shell" },
  { board: "Artboard-brj7", path: "/", depth: "top" },
  // A8a: the three paper pages (no office frame), at depth top on main too. Sign in has no popup, so it declares
  // `popups: false` and check 8 asserts that none opens; the link page's busy state ("Opening your documents") is waited
  // out by the gate's load; the Document is at the design's default document.
  { board: "SignIn", path: "/sign-in", depth: "top", popups: false },
  { board: "Customer-Link", path: "/l#link=executed-1039", depth: "top" },
  { board: "Document", path: "/documents/contract-1039", depth: "top" },
  // A6: a project page under the project frame (app/shell/ProjectFrame.tsx), the Closeout tab of P-1032, at depth top
  // on main too (the frame's More menu, tabs and track are its own controls) until A7b wires the project pages.
  { board: "Project-Closeout", path: "/projects/P-1032/closeout", depth: "top" },
  // A8b: the three phones (no office frame), at depth top on main too. The sales phone and the crew phone open at their
  // design defaults (Gabe's Today; Jaran's install day, offline); the canvass phone opens as Eli.
  { board: "Field-Sales", path: "/sales", depth: "top" },
  { board: "Survey2-Crew", path: "/crew", depth: "top" },
  { board: "Canvass-Phone", path: "/canvass/phone", depth: "top" },
  // A7a: Reports and Settings, at depth top on main too (their sections, panes, sheets and popovers are their own
  // controls, opened at top).
  { board: "Reports", path: "/reports", depth: "top" },
  { board: "Settings", path: "/settings", depth: "top" },
  // A7c: Maps, Canvass and Pricebook, at depth top on main too (their tabs, map tools, sheets and lists are their own
  // controls, opened at top); a full-depth crawl of another page waits for a raised visual-job cap.
  { board: "Maps", path: "/maps", depth: "top" },
  { board: "Canvass", path: "/canvass", depth: "top" },
  { board: "Pricebook", path: "/pricebook", depth: "top" },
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
  // A7d: Tools, the three Team Hub pages, the Customer panel and the Index, at depth top on main too (their tabs, lists,
  // sheets and popovers are their own controls, opened at top). The Customer panel is the panel over the Team Hub's
  // Customers page, opened on the design's default customer (Pat Lindgren), so its address has a query string: the
  // crawl compares `location.href` without its hash against this address as it stands, and the query stays.
  { board: "Tools", path: "/tools", depth: "top" },
  { board: "TeamHub", path: "/team", depth: "top" },
  { board: "TeamHub-Customers", path: "/team/customers", depth: "top" },
  { board: "TeamHub-People", path: "/team/people", depth: "top" },
  { board: "CustomerDrawer", path: "/team/customers?customer=pat-lindgren", depth: "top" },
  { board: "Index", path: "/index", depth: "top" },
];

/** The pages the canvas job crawls at depth full (pull request and main): the ones its 60 minutes are budgeted for. */
export const FULL_ON_MAIN = PAGES.filter((p) => p.depth !== "top").map((p) => p.board);
