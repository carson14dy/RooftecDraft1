// The pixel cases of the "screen done" lane for the Production page (Project-Production, /projects/P-1036/production):
// plan 1.5 asks a screen to match the design also on the empty company (first use) and as each person the design draws it
// for, not only as the Owner (the whole-page `page-production-…` cases of cases-a7b.ts). First screen only, by the picture
// cap. Kept in its own file so a task that runs beside this one adds its rows without touching these (capture.ts pushes
// them onto CASES).
import { A7B_BOARDS } from "./cases-a7b";
import type { Case } from "./capture";

const phone = { width: 390, height: 844 };
const production = A7B_BOARDS.find((b) => b.slug === "production")!;
/** The "Viewing as" bar the frame draws for a person other than the Owner (the same selector as cases-a16b.ts). */
const VIEWING_AS = '.sh-vab[aria-label="Viewing as"]';
/** The readiness panel's first-use text, which `pageVals()` of the design draws instead of the lines. */
const FIRST_USE = '.kit-panel h3:has-text("Readiness starts when")';

const on = (id: string, more: Partial<Case>): Case => ({ id, board: production.board, app: production.app, width: 1440, height: 900, firstScreen: true, ...more });

export const PRODUCTION_CASES: Case[] = [
  // The empty company (panelState first use): the readiness lines are replaced by "Readiness has not started." and the
  // sign-off is off. `shows` is the panel's heading, so a case cannot pass on the ready page.
  on("production-first-use-1440x900", { props: { panelState: "first use" }, shows: FIRST_USE }),
  // At 390 wide the panel is below the first screen, so a step scrolls it into the window (A7c's `scroll`).
  on("production-first-use-390x844", { props: { panelState: "first use" }, steps: [{ scroll: FIRST_USE }], shows: FIRST_USE, ...phone }),
  // The role views: each shows the "Viewing as" bar, which only a person other than the Owner has.
  on("role-production-gabe", { storage: { "rooftec.viewAs": "sales-gabe" }, shows: VIEWING_AS }),
  on("role-production-eli", { storage: { "rooftec.viewAs": "sales-eli" }, shows: VIEWING_AS }),
  on("role-production-gc", { storage: { "rooftec.viewAs": "gc" }, shows: VIEWING_AS }),
  on("role-production-pm", { storage: { "rooftec.viewAs": "pm" }, shows: VIEWING_AS }),
];
