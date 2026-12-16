// How a picture is taken, the same way for the app page and the design page (A3; plan 1.5): the same pinned browser,
// the same fonts, a frozen clock, motion off, device scale 1, at the case's viewport (1440 x 900 or 390 x 844). The
// picture is the whole page, top to bottom, not only its first screen, so everything the page draws is compared: the
// first screen from an ordinary viewport picture, the rest from a full-page picture (shoot()).
// The gate (gate.spec.ts) shoots the app; the re-make (remake.spec.ts, through tools/port/render-canvas.mjs) shoots
// the pinned design. Both call shoot() below, so a picture differs only when the page differs.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

import type { Browser, BrowserContext, Page } from "@playwright/test";

import { DRAFT_KEY } from "../../draft/overrides";
import { A16B_CASES } from "./cases-a16b";
import { A8B } from "./cases-a8b";
import { A7C } from "./cases-a7c";
import { A7B_CASES } from "./cases-a7b";
import { PRODUCTION_CASES } from "./cases-production";
import { A7D } from "./cases-a7d";
import { decodePng, encodePng } from "./png";
import { A8A } from "./cases-a8a";

/**
 * The pinned browser: the Playwright release in package.json and the CI image built for it, by digest. CI runs the
 * gate inside this image (.github/workflows/ci.yml, the visual job), and the reference pictures are made inside it
 * (README.md), so both sides use the same browser build, system libraries and font rasterizer.
 */
export const PINNED = {
  playwright: "1.63.0",
  image: "mcr.microsoft.com/playwright:v1.63.0-noble@sha256:eff16c30e6f3f4af0a03fa4b706120d5e9b0891c344a27d64559aff5900a4a27",
};

/** The sample clock: the same fixed instant tests/sample/links.mjs uses, so dates and times on screen never move. */
export const FIXED_TIME = new Date("2026-11-25T15:00:00-06:00");

/** Chromium flags for repeatable rasterizing (the set A2's before-and-after screenshots used). */
export const LAUNCH_ARGS = [
  "--force-color-profile=srgb",
  "--disable-partial-raster",
  "--disable-skia-runtime-opts",
  "--font-render-hinting=none",
  "--disable-lcd-text",
  "--disable-gpu",
  "--disable-threaded-animation",
  "--disable-threaded-scrolling",
  "--disable-checker-imaging",
];

export type Case = {
  /** The picture's name: tests/visual/goldens/<id>.png. */
  id: string;
  /** The pinned design file the reference picture is rendered from (design/canvas/v1/<board>.dc.html). */
  board: string;
  /** The app page the gate compares with it: a test-build-only address of the sample build (plan 1.3, Stage 1). */
  app: string;
  /** The viewport the page is laid out in. The picture is this wide and as tall as the whole page (shoot()). */
  width: number;
  height: number;
  /**
   * Browser storage set before the page's first script runs, on both sides (A4): a state the viewer chose earlier, such
   * as the collapsed sidebar (`rooftec.side`, the key the design and the office frame share).
   */
  storage?: Record<string, string>;
  /**
   * What is done on the still page before the picture, on both sides (A5): presses, keys, typing and drags that open a
   * popup or put it in a state. Each step is a Playwright action on a selector the pinned markup and the app share.
   */
  steps?: Step[];
  /**
   * A selector that must be on screen when the viewport picture is taken, on both sides (A5): the popup or state the
   * steps open. shoot() fails by name when it is not, so a case cannot pass on a picture of a closed popup.
   */
  shows?: string;
  /**
   * The picture is the first screen only, the viewport picture (A6): for a popup or sheet over a page whose whole length
   * another case already compares (the kit's states on the shell template, against `shell-…`). The popup is compared
   * only in the first screen anyway ("What the full-page picture does to a popup", README.md). The project frame on
   * the Closeout tab has no whole-page case yet, so below its first screen nothing is compared until A7b adds one.
   * A7a: the views of the Dashboard, Reports and Settings beyond their whole pages as the Owner (roles, panel states,
   * sections and panes) are first screen only, by the open question on the 40 MB cap (docs/tasks/A7a.md). A7b: the role
   * views, the empty company and panel states of the ten pages it ports are first-screen pictures too (the picture
   * cap), against the whole-page `page-…` case of the same page.
   */
  firstScreen?: boolean;
  /**
   * The board's tweak props, on both sides (A6): the states a page is put in from outside, such as the panel state
   * ("loading", "unavailable", "first use"), the connection ("offline") and a stale record (`conflict`). The app reads
   * them from the sample build's draft settings (`rooftec.draft.v1`, draft/overrides.ts) before its first script; the
   * design gets them from its runtime (`__dcSetProps` on the root board) once it is on screen, before the steps.
   */
  props?: Record<string, string | boolean>;
  /**
   * The design file's own hash for the state the app's address names (A7a): a Settings pane (`/settings/rates` and
   * `Settings.dc.html#rates`) or a Reports section (`/reports#quality` and `Reports.dc.html#quality`). The design side
   * opens `<board>.dc.html` with it; the app side opens `app` as it is, so the app's own address for the state is what
   * is compared.
   */
  designHash?: string;
};

/**
 * One action before the picture: a press, a key, typing into a field, a drag by a selector's top-left area, or the
 * keyboard focus moved to an element without pressing it (A6: the map takes its keys only while it has the focus, and
 * a press on it would pick a building), or the page scrolled until an element is in the window (A7c: a panel state
 * below the first screen of a phone-sized page).
 */
export type Step = { click: string } | { press: string } | { fill: [string, string] } | { drag: [string, number, number] } | { focus: string } | { scroll: string };

/**
 * The Dashboard with one popup state (A5): the board, its address, a 1440 x 900 window unless a size is given, and what
 * must be on screen in the picture (`shows`).
 */
const pop = (id: string, shows: string, steps: Step[], more: Partial<Case> = {}): Case => ({ id: `popup-${id}`, board: "Artboard-brj7", app: "/", width: 1440, height: 900, steps, shows, ...more });
const phone = { width: 390, height: 844 };
const P = (id: string, sel: string) => `[data-sh-pop="${id}"] ${sel}`;
/** The popup itself: its own element. */
const on = (id: string) => `[data-sh-pop="${id}"]`;
/** A rail tool's mini popup. */
const rail = (id: string) => `#rt-pop[data-sh-pop="${id}"]`;
const menuItem = (id: string, text: string) => P(id, `[role^="menuitem"]:has-text("${text}")`);

/**
 * The states the gate covers. A3: the shell template at both sizes. A4: the Dashboard artboard inside the real office
 * frame (app/shell/, drawn around every office page of the sample build), at 1440 with the sidebar open and collapsed,
 * and at 390, the phone header. The shell template's two cases go through the same frame since A4. Each later screen
 * task adds its own rows (plan 1.5: every artboard as Owner, every shell popup, the role views, the empty company, the
 * panel states, the kit).
 */
export const CASES: Case[] = [
  { id: "shell-1440x900", board: "_Shell", app: "/shell", width: 1440, height: 900 },
  { id: "shell-390x844", board: "_Shell", app: "/shell", width: 390, height: 844 },
  { id: "dashboard-1440x900", board: "Artboard-brj7", app: "/", width: 1440, height: 900 },
  { id: "dashboard-collapsed-1440x900", board: "Artboard-brj7", app: "/", width: 1440, height: 900, storage: { "rooftec.side": "closed" } },
  { id: "dashboard-390x844", board: "Artboard-brj7", app: "/", width: 390, height: 844 },

  // A5: the shell's popups, P-01 to P-14, the sheets, the discard question and the toast, on the Dashboard as the Owner;
  // the role-limited ones as Gabe (Sales) and the General contractor too (`rooftec.viewAs`, View as's own key); three at 390.
  pop("p01-search", on("P-01"), [{ fill: ["#sv-search-in", "lind"] }]),
  pop("p02-filter", on("P-02"), [{ click: "#sv-filt-b" }]),
  pop("p03-company", on("P-03"), [{ click: "#sv-org-b" }]),
  pop("p03a-rename-company", on("P-03a"), [{ click: "#sv-org-b" }, { click: P("P-03", '[role^="menuitem"][aria-checked="true"]') }]),
  pop("p03b-add-company", on("P-03b"), [{ click: "#sv-org-b" }, { click: menuItem("P-03", "Add a company") }]),
  pop("p03a-empty-name", `${on("P-03a")} #sh-sheet-in[aria-invalid="true"]`, [{ click: "#sv-org-b" }, { click: P("P-03", '[role^="menuitem"][aria-checked="true"]') }, { fill: ["#sh-sheet-in", ""] }, { click: '#sh-sheet button:has-text("Save")' }]),
  pop("ask-discard", on("ASK"), [{ click: "#sv-org-b" }, { click: P("P-03", '[role^="menuitem"][aria-checked="true"]') }, { fill: ["#sh-sheet-in", "Renamed company"] }, { press: "Escape" }]),
  pop("p04-team", on("P-04"), [{ click: "#sv-team-b" }]),
  pop("p04b-add-team", on("P-04b"), [{ click: "#sv-team-b" }, { click: menuItem("P-04", "Add a team") }]),
  pop("p05-help", on("P-05"), [{ click: "#sv-help-b" }]),
  pop("p06-notices", on("P-06"), [{ click: "#sh-bell-b" }]),
  pop("p06-notices-all", `${on("P-06")} button[aria-pressed="true"]:has-text("All")`, [{ click: "#sh-bell-b" }, { click: P("P-06", 'button:has-text("All")') }]),
  pop("p07-profile", on("P-07"), [{ click: "#sv-pf-b" }]),
  pop("p07-view-as", `${on("P-07")} #sh-va-b[aria-expanded="true"]`, [{ click: "#sv-pf-b" }, { click: "#sh-va-b" }]),
  pop("p08-settings", on("P-08"), [{ click: "#sv-pf-b" }, { click: menuItem("P-07", "Settings") }]),
  // A16a: the confirm that stands in front of turning Show revenue totals on (P-118), opened from the Owner's switch in Settings.
  pop("p118-revenue-confirm", on("P-118"), [{ click: "#sv-pf-b" }, { click: menuItem("P-07", "Settings") }, { click: "#sv-rev-owner" }]),
  pop("p09-new", on("P-09"), [{ click: "#sh-new-b" }]),
  pop("p10-calendar", rail("P-10"), [{ click: "#rt-tab-cal" }]),
  pop("p11-notes", rail("P-11"), [{ click: "#rt-tab-notes" }]),
  pop("p12-tasks", rail("P-12"), [{ click: "#rt-tab-tasks" }]),
  pop("p13-activity", rail("P-13"), [{ click: "#rt-tab-inbox" }]),
  pop("p14-website", rail("P-14"), [{ click: "#rt-tab-stats" }]),
  pop("p11-notes-free", `${rail("P-11")}.is-free`, [{ click: "#rt-tab-notes" }, { drag: ["#rt-pop .rt-head", 520, 300] }]),
  pop("toast-undo", ".sh-toasts .sh-toast", [{ click: "#rt-tab-notes" }, { fill: ["#sh-note-in", "Call back about the gutters"] }, { click: '#rt-pop button:has-text("Save note")' }]),
  pop("p21-period", on("P-21"), [{ click: "#pg-period-b" }]),
  // The leaderboard menu hangs below a button near the fold of a 900 tall window, so this case has a 1200 tall one: the
  // whole menu is in the first screen (shows requires it whole).
  pop("p22-board-1440x1200", on("P-22"), [{ click: "#pg-board-b" }], { height: 1200 }),
  pop("p07-profile-gabe", on("P-07"), [{ click: "#sv-pf-b" }], { storage: { "rooftec.viewAs": "sales-gabe" } }),
  pop("p08-settings-gabe", on("P-08"), [{ click: "#sv-pf-b" }, { click: menuItem("P-07", "Settings") }], { storage: { "rooftec.viewAs": "sales-gabe" } }),
  pop("p13-activity-gabe", rail("P-13"), [{ click: "#rt-tab-inbox" }], { storage: { "rooftec.viewAs": "sales-gabe" } }),
  pop("p09-new-gc", on("P-09"), [{ click: "#sh-new-b" }], { storage: { "rooftec.viewAs": "gc" } }),
  pop("p08-settings-gc", on("P-08"), [{ click: "#sv-pf-b" }, { click: menuItem("P-07", "Settings") }], { storage: { "rooftec.viewAs": "gc" } }),
  pop("p07-profile-390x844", on("P-07"), [{ click: "#sv-pf-b" }], phone),
  pop("p06-notices-390x844", on("P-06"), [{ click: "#sh-bell-b" }], phone),
  pop("p05-help-390x844", on("P-05"), [{ click: "#sv-help-b" }], phone),
];

/**
 * The shell template with one kit state (A6): the kit index's trigger pressed, the state's own element on screen
 * (`shows`), the first screen only. 1440 x 900 unless a size is given.
 */
const kit = (id: string, shows: string, steps: Step[], more: Partial<Case> = {}): Case => ({ id: `kit-${id}`, board: "_Shell", app: "/shell", width: 1440, height: 900, steps, shows, firstScreen: true, ...more });
/** A kit index row's trigger, by its words. */
const trig = (text: string) => `.pg-kit button:has-text("${text}")`;
/** A kit sheet: the dialog the kit block draws for that popup id. */
const sheet = (id: string) => `[data-sh-pop="${id}"]`;

CASES.push(
  // A6: the kit's states on the shell template (plan 4.1, A6: "every kit piece matches on the shell template's kit states").
  kit("k1-chip", sheet("K1"), [{ click: ".pg-kit .kit-row .kit-chip" }]),
  kit("k1-chip-gabe", sheet("K1"), [{ click: ".pg-kit .kit-row .kit-chip" }], { storage: { "rooftec.viewAs": "sales-gabe" } }),
  kit("k5-new-task", sheet("P-18"), [{ click: trig("New task…") }]),
  kit("k6-reason", sheet("K6"), [{ click: trig("Decline the booking request…") }]),
  kit("k6-reason-required", `${sheet("K6")} #kit-f-text[aria-invalid="true"]`, [{ click: trig("Decline the booking request…") }, { click: `${sheet("K6")} button.sv-pri` }]),
  kit("k6-reason-390x844", sheet("K6"), [{ click: trig("Decline the booking request…") }], { width: 390, height: 844 }),
  kit("k7-evidence", sheet("K7"), [{ click: trig("Attach a signed copy of quote v1, P-1041…") }]),
  kit("k7-evidence-required", `${sheet("K7")} #kit-f-came[aria-invalid="true"]`, [{ click: trig("Attach a signed copy of quote v1, P-1041…") }, { click: `${sheet("K7")} button.sv-pri` }]),
  kit("k8-send", sheet("P-31"), [{ click: trig("Send the P-1039 contract…") }]),
  kit("k8-send-no-mail", sheet("P-31"), [{ click: trig("Send when the app cannot send email…") }]),
  kit("k8-hand-off", sheet("P-30"), [{ click: trig("Hand off Pat’s reply…") }]),
  kit("k13-undo", ".sh-toasts .sh-toast", [{ click: trig("Show the Undo toast") }]),
  kit("k13-recorded", ".sh-toasts .sh-toast", [{ click: trig("Show the Recorded toast") }]),
  // The project frame switched on: its switch sits far down the kit index, so the More menu's press brings the frame
  // back into the first screen with its menu open.
  kit("frame-more", sheet("FRMORE"), [{ click: '.pg-kit button[role="switch"]' }, { click: "#kit-more-b" }]),
  // The panel states (K2) and the connection (K3), set from outside by the board's tweak props (Case.props): the kit
  // index unavailable, loading and empty, and the page offline, at the first screen.
  kit("k2-unavailable", '.kit-panel[role="alert"]', [], { props: { panelState: "unavailable" } }),
  kit("k2-unavailable-390x844", '.kit-panel[role="alert"]', [], { props: { panelState: "unavailable" }, ...phone }),
  kit("k2-loading", '.kit-panel[role="status"]', [], { props: { panelState: "loading" } }),
  kit("k2-first-use", ".kit-panel h3", [], { props: { panelState: "first use" } }),
  kit("k3-offline", "#sh-pill-b", [], { props: { connection: "offline" } }),
  kit("k3-offline-390x844", "#sh-pill-b", [], { props: { connection: "offline" }, ...phone }),
  // K4: a record someone else changed (the conflict tweak): the first Save of a new task writes nothing and the alert
  // says so; Keep my text closes it with the typing kept.
  kit("k4-stale", `${sheet("P-18")} #kit-stale-reload`, [{ click: trig("New task…") }, { fill: [`${sheet("P-18")} #kit-f-text`, "Call Pat about the gutters"] }, { click: `${sheet("P-18")} button.sv-pri` }], { props: { conflict: true } }),
  kit("k4-keep-mine", `${sheet("P-18")} #kit-f-text`, [{ click: trig("New task…") }, { fill: [`${sheet("P-18")} #kit-f-text`, "Call Pat about the gutters"] }, { click: `${sheet("P-18")} button.sv-pri` }, { click: `${sheet("P-18")} button:has-text("Keep my text")` }], { props: { conflict: true } }),
  // K17: Zoom in, Enter with no building picked (the status line asks for an arrow key), then minus: the zoom clears it.
  // The map sits far down the kit index; the press on Zoom in scrolls it to the middle of the window, and a 1200 tall
  // window holds the status line under it whole (shows requires it whole).
  kit("k17-zoom-clears-1440x1200", "#kit-map-st", [{ click: '.kit-mapk button[aria-label="Zoom in"]' }, { focus: "#kit-map" }, { press: "Enter" }, { press: "-" }], { height: 1200 }),
  // K15: a page the role has no access to shows the permission panel alone: Reports as the General contractor.
  { id: "perm-reports-gc", board: "Reports", app: "/reports", width: 1440, height: 900, storage: { "rooftec.viewAs": "gc" }, shows: ".kit-perm", firstScreen: true },
  // A6: the project frame (app/shell/ProjectFrame.tsx) on a project artboard, the Closeout tab of P-1032, at both sizes.
  { id: "project-closeout-1440x900", board: "Project-Closeout", app: "/projects/P-1032/closeout", width: 1440, height: 900, shows: ".kit-fr .kit-crumb", firstScreen: true },
  { id: "project-closeout-390x844", board: "Project-Closeout", app: "/projects/P-1032/closeout", width: 390, height: 844, shows: ".kit-fr .kit-crumb", firstScreen: true },
);

/**
 * A7a: the Dashboard, Reports and Settings (plan 4.1, A7a; plan 1.5, "every artboard as Owner, … the role views, the
 * empty company, the panel states"). Reports and Settings as the Owner are whole pages at both sizes, as the Dashboard
 * has been since A4. Every other view is the first screen only (`firstScreen`), the open question on the 40 MB cap
 * (docs/tasks/A7a.md): the role views (View as: Allen the Project manager, Gabe and Eli in Sales, Jaran the General
 * contractor; Reports as Jaran is A6's `perm-reports-gc`), the empty company (the "first use" panel state), loading,
 * unavailable and offline, the Dashboard's Week view, Reports' five other sections and Settings' fourteen other panes.
 * Which views were also compared outside the gate, and how (whole or first screen), is listed in the record.
 */
const DASH = { board: "Artboard-brj7", app: "/" };
const REPORTS = { board: "Reports", app: "/reports" };
const SETTINGS = { board: "Settings", app: "/settings" };
const wide = { width: 1440, height: 900 };
const first = { firstScreen: true };
const viewAs = (v: string) => ({ storage: { "rooftec.viewAs": v } });
/** The "Viewing as" bar, drawn while the Owner views as someone else. */
const VA = '.sh-vab[aria-label="Viewing as"]';
/** Reports' sections (its hash; the app's address keeps the hash) and the heading each draws. */
const SECTIONS: [string, string][] = [
  ["receivables", "#pg-rec-h"],
  ["margin", "#pg-mar-h"],
  ["quality", "#pg-q-h"],
  ["canvass", "#pg-cv-h"],
  ["exports", "#pg-ex-h"],
];
/** Settings' panes after the first (Company): the pane in the address (`/settings/:pane`, plan 1.2) and its name in the pane list. */
const PANES: [string, string][] = [
  ["roles", "Roles and visibility"],
  ["rates", "Rates and settings"],
  ["paperwork", "Paperwork rules"],
  ["documents", "Documents and numbering"],
  ["payments", "Payments"],
  ["data", "Data and backups"],
  ["sources", "Data sources"],
  ["website", "Website"],
  ["ready", "Getting ready"],
  ["lists", "Lists"],
  ["notices", "Notifications"],
  ["storm", "Storm and map data"],
  ["words", "Words"],
  ["profile", "Your profile"],
];
/** The first-use panel (the empty company): a panel with no status or alert role. */
const FIRST_USE = ".kit-panel:not([role])";
const paneShows = (name: string) => `.pg-nav button[aria-current="page"]:has-text("${name}")`;

CASES.push(
  // The plain artboards, whole, as the Owner.
  { id: "reports-1440x900", ...REPORTS, ...wide },
  { id: "reports-390x844", ...REPORTS, ...phone },
  { id: "settings-1440x900", ...SETTINGS, ...wide },
  { id: "settings-390x844", ...SETTINGS, ...phone },
  // The role views (permissions: the access table of the sample registry, plan 1.4): the Dashboard's cards scoped to
  // the role; Reports' Paperwork dates as the Project manager and Sales (its default section), Speed and quality as
  // Sales ("Your first replies") and a section only the Owner reads ("Owner only."); Settings' two panes.
  { id: "dashboard-pm-1440x900", ...DASH, ...wide, ...viewAs("pm"), shows: VA, ...first },
  { id: "dashboard-gabe-1440x900", ...DASH, ...wide, ...viewAs("sales-gabe"), shows: VA, ...first },
  { id: "dashboard-gc-1440x900", ...DASH, ...wide, ...viewAs("gc"), shows: VA, ...first },
  { id: "dashboard-eli-390x844", ...DASH, ...phone, ...viewAs("sales-eli"), shows: VA, ...first },
  { id: "reports-pm-1440x900", ...REPORTS, ...wide, ...viewAs("pm"), shows: VA, ...first },
  { id: "reports-gabe-1440x900", ...REPORTS, ...wide, ...viewAs("sales-gabe"), shows: VA, ...first },
  { id: "reports-eli-390x844", ...REPORTS, ...phone, ...viewAs("sales-eli"), shows: VA, ...first },
  { id: "reports-quality-gabe-1440x900", ...REPORTS, app: "/reports#quality", designHash: "#quality", ...wide, ...viewAs("sales-gabe"), shows: ".pg-mine h3", ...first },
  { id: "reports-margin-gabe-1440x900", ...REPORTS, app: "/reports#margin", designHash: "#margin", ...wide, ...viewAs("sales-gabe"), shows: 'section[data-s="margin"] .kit-panel:has-text("Owner only.")', ...first },
  { id: "settings-pm-1440x900", ...SETTINGS, ...wide, ...viewAs("pm"), shows: paneShows("Your access"), ...first },
  { id: "settings-gabe-1440x900", ...SETTINGS, ...wide, ...viewAs("sales-gabe"), shows: paneShows("Your access"), ...first },
  { id: "settings-eli-390x844", ...SETTINGS, ...phone, ...viewAs("sales-eli"), shows: VA, ...first },
  { id: "settings-gc-390x844", ...SETTINGS, ...phone, ...viewAs("gc"), shows: VA, ...first },
  // The empty company: the "first use" panel state, where each page draws it (Reports' Speed and quality table, the
  // labor warranty on Settings' Documents pane).
  { id: "dashboard-first-use-1440x900", ...DASH, ...wide, props: { panelState: "first use" }, shows: FIRST_USE, ...first },
  { id: "dashboard-first-use-390x844", ...DASH, ...phone, props: { panelState: "first use" }, shows: FIRST_USE, ...first },
  { id: "reports-quality-first-use-1440x900", ...REPORTS, app: "/reports#quality", designHash: "#quality", ...wide, props: { panelState: "first use" }, shows: "#pg-q-h", ...first },
  { id: "settings-documents-first-use-1440x900", ...SETTINGS, app: "/settings/documents", designHash: "#documents", ...wide, props: { panelState: "first use" }, shows: paneShows("Documents and numbering"), ...first },
  // Loading and unavailable where each page draws them (the Dashboard's Schedule and Projects, Reports' Speed and
  // quality table, Settings' Rates table), and offline at 390 (the connection pill and each page's offline lines).
  { id: "dashboard-loading-1440x900", ...DASH, ...wide, props: { panelState: "loading" }, shows: '.kit-panel[role="status"]', ...first },
  { id: "dashboard-unavailable-1440x900", ...DASH, ...wide, props: { panelState: "unavailable" }, shows: '.kit-panel[role="alert"]', ...first },
  { id: "dashboard-offline-390x844", ...DASH, ...phone, props: { connection: "offline" }, shows: "#sh-pill-b", ...first },
  { id: "reports-quality-loading-1440x900", ...REPORTS, app: "/reports#quality", designHash: "#quality", ...wide, props: { panelState: "loading" }, shows: '.kit-panel[role="status"]', ...first },
  { id: "reports-quality-unavailable-1440x900", ...REPORTS, app: "/reports#quality", designHash: "#quality", ...wide, props: { panelState: "unavailable" }, shows: '.kit-panel[role="alert"]', ...first },
  { id: "reports-quality-offline-390x844", ...REPORTS, app: "/reports#quality", designHash: "#quality", ...phone, props: { connection: "offline" }, shows: "#sh-pill-b", ...first },
  { id: "settings-rates-loading-1440x900", ...SETTINGS, app: "/settings/rates", designHash: "#rates", ...wide, props: { panelState: "loading" }, shows: '.kit-panel[role="status"]', ...first },
  { id: "settings-rates-unavailable-1440x900", ...SETTINGS, app: "/settings/rates", designHash: "#rates", ...wide, props: { panelState: "unavailable" }, shows: '.kit-panel[role="alert"]', ...first },
  { id: "settings-rates-offline-390x844", ...SETTINGS, app: "/settings/rates", designHash: "#rates", ...phone, props: { connection: "offline" }, shows: "#sh-pill-b", ...first },
  // The Dashboard's Week view (the schedule's Day and Week switch, kept in rooftec.dash.view as the design keeps it).
  { id: "dashboard-week-1440x900", ...DASH, ...wide, storage: { "rooftec.dash.view": "week" }, shows: '.sv-seg[aria-pressed="true"]:text-is("Week")', ...first },
  // Reports' other sections and Settings' other panes, as the Owner, at the address that opens each.
  ...SECTIONS.map(([sec, h]): Case => ({ id: `reports-${sec}-1440x900`, ...REPORTS, app: `/reports#${sec}`, designHash: `#${sec}`, ...wide, shows: h, ...first })),
  ...PANES.map(([pane, name]): Case => ({ id: `settings-${pane}-1440x900`, ...SETTINGS, app: `/settings/${pane}`, designHash: `#${pane}`, ...wide, shows: paneShows(name), ...first })),
  // At 390 wide the pane list is a sideways strip, scrolled to keep the open pane's button in view (pgNavShow; A7a's
  // one difference, app/sample/office.tsx). Your profile is the last pane, the strip scrolled furthest (1,219 px).
  { id: "settings-profile-390x844", ...SETTINGS, app: "/settings/profile", designHash: "#profile", ...phone, shows: paneShows("Your profile"), ...first },
);
// A8b: Sales phone, Crew phone and Canvass phone, and the Español pictures (cases-a8b.ts).
CASES.push(...A8B);

// A7c: Maps, Canvass and Pricebook (cases-a7c.ts).
CASES.push(...A7C);

// A8a: Sign in, the Customer document and the Customer link page (cases-a8a.ts).
CASES.push(...A8A);

// A7b: the Pipeline and the nine project pages (cases-a7b.ts).
CASES.push(...A7B_CASES);

// Screen done, the Production page: first use and the role views (cases-production.ts).
CASES.push(...PRODUCTION_CASES);

// A7d: Tools, the Team Hub (three), the Customer panel and the Index (cases-a7d.ts).
CASES.push(...A7D);
// A16b: the role views the plan names that no earlier case drew (cases-a16b.ts).
CASES.push(...A16B_CASES);

/** The selector that is present once a page has its board on screen. */
export const READY = {
  /** The sample build marks the mounted board on the root element (app/ui/dc.ts). */
  app: (board: string) => `html[data-dc-mounted="${board}"] div.sc-host`,
  /** The design tool's runtime puts the board in a host element. */
  design: () => "div.sc-host",
};

/** The seven faces the design's font link asks for, from the @fontsource packages the app bundles (A2). */
const FONT_SHEETS = [
  "@fontsource/ibm-plex-sans/400.css",
  "@fontsource/ibm-plex-sans/500.css",
  "@fontsource/ibm-plex-sans/600.css",
  "@fontsource/ibm-plex-sans/700.css",
  "@fontsource/ibm-plex-mono/400.css",
  "@fontsource/ibm-plex-mono/500.css",
  "@fontsource/ibm-plex-mono/600.css",
];

/**
 * The answer to the design's Google Fonts link: the app's own bundled faces (app/styles/fonts.css imports the same
 * seven sheets), each font file pointed at `base` + its path under node_modules. So both sides draw with the same
 * font files, and no request leaves the machine.
 */
export function designFontCss(base: string): { css: string; files: Map<string, string> } {
  const require = createRequire(import.meta.url);
  const files = new Map<string, string>();
  const css = FONT_SHEETS.map((sheet) => {
    const path = require.resolve(sheet);
    const pkg = sheet.split("/").slice(0, 2).join("/");
    return readFileSync(path, "utf8").replace(/url\(\.\/files\/([^)]+)\)/g, (_m, name: string) => {
      const served = `/_fonts/${pkg}/files/${name}`;
      files.set(served, join(dirname(path), "files", name));
      return `url(${base}${served})`;
    });
  }).join("\n");
  return { css, files };
}

/**
 * A fresh context for one case: the case's viewport at device scale 1, light colours, reduced motion, US English,
 * Central time, no service worker. Only 127.0.0.1 is reachable; on the design side the Google Fonts sheet is answered
 * with `design.fontCss` (designFontCss), and every other outside request is refused. The app side gets the case's tweak
 * props in its draft settings (Case.props).
 */
export async function newCaseContext(browser: Browser, c: Case, design?: { fontCss: string }): Promise<BrowserContext> {
  const fontCss = design?.fontCss;
  const ctx = await browser.newContext({
    viewport: { width: c.width, height: c.height },
    deviceScaleFactor: 1,
    colorScheme: "light",
    reducedMotion: "reduce",
    forcedColors: "none",
    locale: "en-US",
    timezoneId: "America/Chicago",
    serviceWorkers: "block",
  });
  // The app side reads the case's tweak props from the draft settings; the design side gets them in shoot().
  const storage = { ...c.storage, ...(c.props && !design ? { [DRAFT_KEY]: JSON.stringify(c.props) } : {}) };
  if (Object.keys(storage).length) {
    const entries = Object.entries(storage);
    await ctx.addInitScript((pairs: [string, string][]) => {
      for (const [k, v] of pairs) window.localStorage.setItem(k, v);
    }, entries);
  }
  await ctx.route(
    (url) => url.hostname !== "127.0.0.1",
    (route) => {
      const u = new URL(route.request().url());
      if (fontCss && u.hostname === "fonts.googleapis.com") return route.fulfill({ status: 200, contentType: "text/css", body: fontCss });
      return route.abort();
    },
  );
  return ctx;
}

/** Waits until the page is still: fonts loaded, no DOM change for `quiet` ms, then two frames. */
async function still(page: Page, quiet = 600, max = 15_000): Promise<void> {
  await page.evaluate(
    ([quiet, max]) =>
      new Promise<void>((done) => {
        const t0 = performance.now();
        let last = performance.now();
        const mo = new MutationObserver(() => (last = performance.now()));
        mo.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
        const tick = () => {
          const now = performance.now();
          if (now - last >= quiet || now - t0 >= max) {
            mo.disconnect();
            requestAnimationFrame(() => requestAnimationFrame(() => done()));
          } else setTimeout(tick, 50);
        };
        void document.fonts.ready.then(tick);
      }),
    [quiet, max] as const,
  );
}

/**
 * Opens `url` in a fresh page of `ctx` at the frozen clock, waits for `ready` and for the page to be still, and takes
 * the full-page picture (the whole scrolling page, laid out at the case's viewport) with animations stopped and the
 * caret hidden. Page errors are collected into `errors`. With `shows`, that selector must be on screen just before and
 * just after the viewport picture, or the shot fails by name (a popup a resize or a slow step closed is never compared).
 * `tweak` runs on the still page just before the picture (the gate's self-test changes one colour there).
 */
export async function shoot(
  ctx: BrowserContext,
  url: string,
  ready: string,
  opts: { errors?: string[]; tweak?: (page: Page) => Promise<void>; steps?: Step[]; shows?: string; firstScreen?: boolean; designProps?: Record<string, string | boolean> } = {},
): Promise<Buffer> {
  const page = await ctx.newPage();
  page.on("pageerror", (e) => opts.errors?.push(e.message));
  page.on("dialog", (d) => void d.dismiss().catch(() => {}));
  try {
    await page.clock.setFixedTime(FIXED_TIME);
    await page.goto(url, { waitUntil: "load" });
    await page.waitForSelector(ready, { state: "attached", timeout: 30_000 });
    await still(page);
    // Every face the page asked for has loaded (a face still loading would draw the fallback font).
    await page.waitForFunction(() => [...document.fonts].every((f) => f.status !== "loading"), null, { timeout: 15_000 });
    await still(page, 300);
    if (opts.designProps) {
      // The design side's tweak props (Case.props): set on the root board through the design runtime, as its own
      // tweak panel does, then the page settles again.
      await page.evaluate((p) => {
        const w = window as unknown as { __dcSetProps?: (name: string, props: unknown) => void; __dcRootName?: () => string };
        if (!w.__dcSetProps || !w.__dcRootName) throw new Error("the design runtime does not offer __dcSetProps");
        w.__dcSetProps(w.__dcRootName(), p);
      }, opts.designProps);
      await still(page, 300);
    }
    if (opts.steps?.length) {
      for (const st of opts.steps) await step(page, st);
      await still(page, 300);
    }
    if (opts.tweak) {
      await opts.tweak(page);
      await still(page, 300);
    }
    // The first screen is taken as an ordinary viewport picture first, then laid over the top of the full-page picture.
    // A full-page picture is captured past the viewport, and Chromium sometimes re-rasters the tiles already on screen
    // during that capture and sometimes keeps them; a dotted underline then lands one pixel to either side. The main run
    // 46198311245 (2026-11-28) failed the Dashboard at 390 wide with 38 pixels under "SD" and "FTC", and 2 to 3 runs in
    // 40 did the same locally. The part below the first screen is always rastered afresh, so it does not vary.
    const shot = { animations: "disabled", caret: "hide", scale: "css", type: "png" } as const;
    if (opts.shows) await onScreen(page, opts.shows, "before");
    const top = decodePng(await page.screenshot(shot));
    if (opts.shows) await onScreen(page, opts.shows, "after");
    if (opts.firstScreen) return encodePng(top);
    const full = decodePng(await page.screenshot({ ...shot, fullPage: true }));
    if (top.width !== full.width || top.height > full.height) return encodePng(top);
    top.data.copy(full.data, 0);
    return encodePng(full);
  } finally {
    await page.close();
  }
}

/**
 * How many times a case whose picture differs is taken again, each time on a fresh page load in a new context, before
 * it fails (A5, review 3). On about 1 page load in 100 (about 4 in 100 on a busy machine), measured 2026-11-29 in the
 * pinned image, Chromium rasters the Dashboard schedule's sticky day header and the row under it with other
 * anti-aliasing for the whole life of that page (913 to 1,206 pixels, always inside x 85 to 608, y 282 to 405). A fresh
 * load is usually good again, not always: of 10 loads taken again (2026-11-29), 9 were good and 1 was bad again with
 * the identical picture (popup-p09-new-gc, passed on try 3). The rate is not even: popup-p09-new-gc differed on its
 * first try in 6 of 155 shots, the other Dashboard cases in 3 of 565. So a run fails only when a case's two retried
 * loads are both bad as well, and one bad retried load has been seen. A real difference is in every load, so it still
 * fails every try. The flags (LAUNCH_ARGS) are
 * not changed for it: that would change the pictures already on main.
 */
export const FRESH_RETRIES = 2;

/** One try of a case: what differed (0 is a pass) and a line saying what was compared. */
export type Try = { different: number; says: string };

/**
 * Runs `attempt` (which must load a fresh page in a new context) until it differs by 0 pixels, at most 1 +
 * FRESH_RETRIES times. Every try that differed is reported through `note` with its pixel count, so a flake that a later
 * try passed is seen in the log and in the test's annotations. Returns every try; the case passes only when the last
 * one is 0.
 */
export async function freshTries<T extends Try>(attempt: (n: number) => Promise<T>, note: (n: number, t: T) => void): Promise<T[]> {
  const tries: T[] = [];
  for (let n = 0; n <= FRESH_RETRIES; n++) {
    const t = await attempt(n);
    tries.push(t);
    if (t.different === 0) break;
    note(n, t);
  }
  return tries;
}

/** The note for a try that differed: printed and annotated by both specs alike. */
export function tryNote(id: string, n: number, t: Try): string {
  const left = FRESH_RETRIES - n;
  return `${id}: try ${n + 1} of ${FRESH_RETRIES + 1} differed: ${t.says}; ${left ? `taken again on a fresh page load (${left} left)` : "no try left, the case fails"}`;
}

/** Fails unless `sel` matches an element that is drawn and wholly inside the window (`when`: before or after the viewport picture). */
async function onScreen(page: Page, sel: string, when: string): Promise<void> {
  const el = page.locator(sel).first();
  const ok =
    (await el.count()) > 0 &&
    (await el.evaluate((e) => {
      const r = e.getBoundingClientRect();
      const cs = getComputedStyle(e);
      // Whole, inside the window: the part of a picture below the first screen comes from the full-page picture, whose
      // resize closes some popups (the design's own rule), so a popup cut at the fold would be compared only in part.
      return r.width > 0 && r.height > 0 && r.top >= 0 && r.left >= 0 && r.bottom <= window.innerHeight && r.right <= window.innerWidth && cs.visibility !== "hidden" && cs.display !== "none";
    }));
  if (!ok) throw new Error(`${sel} is not wholly on screen ${when} the viewport picture: the case's steps did not leave it open`);
}

/** Does one step on the page, then lets it settle. */
async function step(page: Page, s: Step): Promise<void> {
  if ("click" in s) await page.click(s.click);
  else if ("press" in s) await page.keyboard.press(s.press);
  else if ("fill" in s) await page.fill(s.fill[0], s.fill[1]);
  else if ("focus" in s) await page.focus(s.focus);
  else if ("scroll" in s) await page.locator(s.scroll).first().scrollIntoViewIfNeeded();
  else {
    const [sel, x, y] = s.drag;
    const box = await page.locator(sel).boundingBox();
    if (!box) throw new Error(`nothing to drag at ${sel}`);
    await page.mouse.move(box.x + 60, box.y + 12);
    await page.mouse.down();
    await page.mouse.move(box.x + 50, box.y + 22, { steps: 2 });
    await page.mouse.move(x, y, { steps: 10 });
    await page.mouse.up();
  }
  await still(page, 150, 5_000);
}

/** The repository's goldens folder. */
export const GOLDENS = new URL("./goldens/", import.meta.url);
