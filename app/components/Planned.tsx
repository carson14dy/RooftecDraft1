import type { IconName } from "./Icon";

/**
 * The items Carson's templates show that Rooftec has not built (design-system.md 4.3; template-route-map.md). Each one
 * leads to one honest page, /planned/<item>, that names the task backing it, or says it is not in the plan. Nothing
 * here is a promise, a mock or a control that looks usable. When an item is built, it leaves this list.
 */
export interface PlannedItem {
  /** The path segment: /planned/<key>. */
  key: string;
  label: string;
  icon: IconName;
  /** One line on what it will hold. */
  holds: string;
  /** The plan task that backs it ("T15"), or null when no task does. */
  task: string | null;
  /** What that task covers, or why no task does. */
  note: string;
}

export const NOT_IN_PLAN = "Not in the plan: Carson decides";

export const PLANNED: readonly PlannedItem[] = [
  {
    key: "dashboard",
    label: "Dashboard",
    icon: "house",
    holds: "The day's appointments, next actions and due dates in one view.",
    task: null,
    note: "No plan task names a dashboard. Drive times and routing are not in the plan and would need a paid or licensed service.",
  },
  {
    key: "calendar",
    label: "Calendar",
    icon: "calendar",
    holds: "Install dates and deliveries on a calendar.",
    task: "T15",
    note: "Install scheduling is part of T15. Syncing with an outside calendar comes after the pilot.",
  },
  {
    key: "planner",
    label: "Planner",
    icon: "clipboard",
    holds: "Tasks, time blocks and crew capacity.",
    task: null,
    note: "The plan has no task, time-block or capacity model.",
  },
  {
    key: "aerial",
    label: "Aerial Imagery",
    icon: "drone",
    holds: "An internal draft panel from public aerial imagery. Draft values stay internal and never reach a customer.",
    task: "T16",
    note: "T16 covers the internal draft panel from NAIP 2023 imagery only.",
  },
  {
    key: "documents",
    label: "Documents",
    icon: "documents",
    holds: "Quotes, agreements and payment documents from every project in one list.",
    task: null,
    note: "Each project keeps its own documents today. No plan task names a list across projects.",
  },
  {
    key: "productivity",
    label: "Productivity",
    icon: "bars",
    holds: "The pilot report, built from events Rooftec already stores.",
    task: "T17",
    note: "T17 covers the pilot report. Wider reporting comes after the pilot.",
  },
  // Project workspace tiles and Settings tiles that are not built yet.
  {
    key: "inspection",
    label: "Inspection",
    icon: "clipboard",
    holds: "The plan's one fixed inspection checklist: layers, decking, ventilation, flashing, gutters and access.",
    task: null,
    note: "The checklist is in the plan (S5/P14) but no task builds it yet.",
  },
  {
    key: "materials",
    label: "Prepare materials",
    icon: "list",
    holds: "Pick lists, purchases, receipts and returns for a project's materials.",
    task: "T15",
    note: "Materials ordering and receiving are part of T15.",
  },
  {
    key: "production",
    label: "Production and changes",
    icon: "calendar",
    holds: "Work orders, crew acceptance, schedule entries and change orders.",
    task: "T15",
    note: "Production, scheduling and change orders are part of T15.",
  },
  {
    key: "closeout",
    label: "Closeout and warranty",
    icon: "check",
    holds: "Punch items, the completion certificate and the warranty record.",
    task: "T15",
    note: "Closeout is part of T15. The warranty terms are Carson's to set.",
  },
  {
    key: "team",
    label: "Team and permissions",
    icon: "user",
    holds: "Team members, their roles and the Estimator's internal-cost permission.",
    task: null,
    note: "Members are invited today without a screen for it. No plan task names a team screen.",
  },
];

/** The six sidebar items that are not built, in the sidebar's order. */
export const PLANNED_NAV = ["dashboard", "calendar", "planner", "aerial", "documents", "productivity"] as const;

export const plannedItem = (key: string | undefined): PlannedItem | undefined => PLANNED.find((p) => p.key === key);

/** The words that name the backing: "Backed by T15", or "Not in the plan: Carson decides". */
export const backing = (p: PlannedItem): string => (p.task ? `Backed by ${p.task}` : NOT_IN_PLAN);
