// The pixel cases of A7b: the Pipeline artboard and the nine project-page artboards (the Overview, the Lead tab, Measure,
// Quote, Agreement, Payments, Materials, Production, Closeout), each inside the office frame and, for the nine, the
// project frame (app/shell/ProjectFrame.tsx), in the sample test build. Kept in its own file so a task that runs beside
// this one adds its rows without touching these (capture.ts pushes them onto CASES).
import type { Case, Step } from "./capture";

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

export type { Step };
