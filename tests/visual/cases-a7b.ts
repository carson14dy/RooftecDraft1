// The pixel cases of A7b: the Pipeline artboard and the nine project-page artboards (the Overview, the Lead tab, Measure,
// Quote, Agreement, Payments, Materials, Production, Closeout), each inside the office frame and, for the nine, the
// project frame (app/shell/ProjectFrame.tsx), in the sample test build. Kept in its own file so a task that runs beside
// this one adds its rows without touching these (capture.ts pushes them onto CASES).
import type { Case } from "./capture";

const phone = { width: 390, height: 844 };

/**
 * The ten artboards and the address each is compared at: the design file opens on its own default job (the design's
 * PAGE.defaultJob; app/sample/addresses.ts keeps the same table), so the app address names that job.
 */
export const A7B_BOARDS = [
  { slug: "pipeline", board: "Pipeline", app: "/pipeline" },
  { slug: "overview", board: "Survey2-Project", app: "/projects/P-1039" },
  { slug: "lead", board: "Project-Lead", app: "/projects/P-1045" },
  { slug: "measure", board: "Project-Measure", app: "/projects/P-1041/measure" },
  { slug: "quote", board: "Survey2-Quote", app: "/projects/P-1041/quote" },
  { slug: "agreement", board: "Project-Agreement", app: "/projects/P-1039/agreement" },
  { slug: "payments", board: "Project-Payments", app: "/projects/P-1032/payments" },
  { slug: "materials", board: "Project-Materials", app: "/projects/P-1036/materials" },
  { slug: "production", board: "Project-Production", app: "/projects/P-1036/production" },
  { slug: "closeout", board: "Project-Closeout", app: "/projects/P-1032/closeout" },
] as const;

export const A7B_CASES: Case[] = [];

// Every artboard as the Owner, the whole page, at both sizes (plan 1.5).
for (const b of A7B_BOARDS) {
  A7B_CASES.push({ id: `page-${b.slug}-1440x900`, board: b.board, app: b.app, width: 1440, height: 900 });
  A7B_CASES.push({ id: `page-${b.slug}-390x844`, board: b.board, app: b.app, ...phone });
}

/** The page of `slug`, as a case: the board, the address and a 1440 x 900 window unless a size is given. */
const at = (slug: (typeof A7B_BOARDS)[number]["slug"], id: string, more: Partial<Case> = {}): Case => {
  const b = A7B_BOARDS.find((x) => x.slug === slug)!;
  return { id, board: b.board, app: b.app, width: 1440, height: 900, ...more };
};
/** A popup the page draws (the page's own, `PG-…`, or the frame's, `P-…`). */
const pop = (id: string) => `[data-sh-pop="${id}"]`;

// The role views, the empty company and the panel states, and the states a press opens. Plan 1.5 names them; the app
// plan's picture cap (open question 2 of A6) keeps them to the first screen, so each is a viewport picture (`firstScreen`):
// the page's whole length is compared by its plain case above. The View as key is `rooftec.viewAs`, the viewer's own.
// Every other role, panel state and tweak of the ten pages (the whole page at 1440, the four other viewers, the three
// panel states, offline and each page tweak) was compared at 0 pixels outside the gate (tests/visual/README.md, A7b).
A7B_CASES.push(
  // Role views: a role that sees less, or other words, than the Owner (permissions.md).
  at("pipeline", "role-pipeline-gabe", { storage: { "rooftec.viewAs": "sales-gabe" }, firstScreen: true }),
  at("pipeline", "role-pipeline-eli", { storage: { "rooftec.viewAs": "sales-eli" }, firstScreen: true }),
  at("pipeline", "role-pipeline-gc", { storage: { "rooftec.viewAs": "gc" }, firstScreen: true }),
  at("overview", "role-overview-gc", { storage: { "rooftec.viewAs": "gc" }, firstScreen: true }),
  at("payments", "role-payments-gabe", { storage: { "rooftec.viewAs": "sales-gabe" }, firstScreen: true }),
  at("payments", "role-payments-gc", { storage: { "rooftec.viewAs": "gc" }, firstScreen: true }),
  // The empty company and the panel states (K2), set from outside by the board's tweak props (Case.props).
  at("pipeline", "empty-pipeline", { props: { emptyStates: true }, firstScreen: true }),
  at("pipeline", "empty-pipeline-390x844", { props: { emptyStates: true }, firstScreen: true, ...phone }),
  // The first-use panel is the Activity feed's ("Nothing has happened on this job yet."), which is below the first screen
  // of the plain Overview: the step moves the keyboard focus to the panel's button, which scrolls the panel into the
  // window, and `shows` fails the case if it is not whole on screen (an earlier id, `first-use-overview`, compared the
  // plain first screen and passed without the panel).
  at("overview", "first-use-overview-feed", { props: { panelState: "first use" }, steps: [{ focus: '[data-s="activity"] .kit-panel button' }], shows: '[data-s="activity"] .kit-panel', firstScreen: true }),
  at("materials", "unavailable-materials", { props: { panelState: "unavailable" }, firstScreen: true }),
  // The Payments tab in Español (Carson, 2026-11-17, rows W38 and W60): the language tweak, by person otherwise.
  at("payments", "payments-es", { props: { language: "Español" }, firstScreen: true }),
  // States a press opens: each page's own popup or tab, the element on screen in the picture (`shows`).
  at("pipeline", "pipeline-row-more", { steps: [{ click: "#pg-more-P-1039" }], shows: pop("PG-ROW"), firstScreen: true }),
  at("quote", "quote-history", { steps: [{ click: 'button:has-text("History") >> nth=0' }], shows: pop("PG-HIST"), firstScreen: true }),
  at("payments", "payments-record", { steps: [{ click: 'button:has-text("Record payment…") >> nth=0' }], shows: pop("PG-62"), firstScreen: true }),
  at("closeout", "closeout-walkthrough", { steps: [{ click: 'button:has-text("Record the walkthrough") >> nth=0' }], shows: pop("PG-WALK"), firstScreen: true }),
  at("materials", "materials-deliveries", { steps: [{ click: "#pg-tab-deliveries" }], shows: "#pg-tab-deliveries", firstScreen: true }),
);
