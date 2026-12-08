// A16b's cases (plan 4.1, A16b: "role pictures: six screens as Owner, Gabe, Eli and Jaran, at two sizes"). Cases only: the reference
// pictures are made by the coordinator with the design folder. The six screens are the Dashboard, the Pipeline, Reports, Settings and
// two project tabs (Overview, Payments). The Owner's whole pages at both sizes already exist (dashboard-*, reports-*, settings-*,
// page-pipeline-*, page-overview-*, page-payments-*), as do the role views listed in docs/tasks/A16b.md; each case below fills one
// missing (screen, person, size), the first screen only (the picture cap). The sample build draws the same frame the live bar uses.
import type { Case } from "./capture";

const SIZES = { wide: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } } as const;
const WHO = { gabe: "sales-gabe", eli: "sales-eli", gc: "gc" } as const;
const VA = '.sh-vab[aria-label="Viewing as"]';
const SCREENS = {
  dashboard: { board: "Artboard-brj7", app: "/" },
  pipeline: { board: "Pipeline", app: "/pipeline" },
  reports: { board: "Reports", app: "/reports" },
  settings: { board: "Settings", app: "/settings" },
  overview: { board: "Survey2-Project", app: "/projects/P-1039" },
  payments: { board: "Project-Payments", app: "/projects/P-1032/payments" },
} as const;

/** The (screen, person, size) pictures the existing cases lack. */
const MISSING: Array<[keyof typeof SCREENS, keyof typeof WHO, keyof typeof SIZES]> = [
  ["dashboard", "gabe", "phone"], ["dashboard", "gc", "phone"], ["dashboard", "eli", "wide"],
  ["pipeline", "gabe", "phone"], ["pipeline", "eli", "phone"], ["pipeline", "gc", "phone"],
  ["reports", "gabe", "phone"], ["reports", "eli", "wide"], ["reports", "gc", "phone"],
  ["settings", "gabe", "phone"], ["settings", "eli", "wide"], ["settings", "gc", "wide"],
  ["overview", "gabe", "wide"], ["overview", "gabe", "phone"], ["overview", "eli", "wide"], ["overview", "eli", "phone"], ["overview", "gc", "phone"],
  ["payments", "gabe", "phone"], ["payments", "eli", "wide"], ["payments", "eli", "phone"], ["payments", "gc", "phone"],
];

export const A16B_CASES: Case[] = MISSING.map(([screen, who, size]) => ({
  id: `role-${screen}-${who}-${SIZES[size].width}x${SIZES[size].height}`,
  ...SCREENS[screen],
  ...SIZES[size],
  storage: { "rooftec.viewAs": WHO[who] },
  shows: VA,
  firstScreen: true,
}));
