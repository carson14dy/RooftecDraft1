/**
 * The 12-step track (A17; design/canvas/v1/DESIGN.md). A job's step is worked out from what is stored, never typed:
 * the eight stage statuses, the quote versions' states, the closeout records and retirement. Pure: no I/O.
 */

export const STEPS = ["opportunity-leads", "leads", "inspection", "quote", "proposal", "agreement", "materials", "install", "closeout", "paid", "follow-up", "lost-dead"] as const;
export type Step = (typeof STEPS)[number];

export const STEP_LABELS: Record<Step, string> = {
  "opportunity-leads": "Opportunity Leads",
  leads: "Leads",
  inspection: "Inspection",
  quote: "Quote",
  proposal: "Proposal",
  agreement: "Agreement",
  materials: "Materials",
  install: "Install",
  closeout: "Closeout",
  paid: "Paid",
  "follow-up": "Follow Up",
  "lost-dead": "Lost & Dead",
};

/** The top-level groups of the Pipeline tab, in order; the last is the exit. */
export const STEP_GROUPS = [
  { key: "leads", label: "Leads", steps: ["opportunity-leads", "leads", "inspection"] },
  { key: "bids", label: "Bids", steps: ["quote", "proposal"] },
  { key: "agreement", label: "Agreement", steps: ["agreement"] },
  { key: "install", label: "Install", steps: ["materials", "install"] },
  { key: "closeout", label: "Closeout", steps: ["closeout", "paid", "follow-up"] },
  { key: "lost-dead", label: "Lost & Dead", steps: ["lost-dead"] },
] as const satisfies readonly { key: string; label: string; steps: readonly Step[] }[];

export type StageState = "not_started" | "in_progress" | "held" | "done";
export type QuoteState = "draft" | "returned" | "approved" | "issued" | "accepted" | "declined" | "voided";

export interface StepInput {
  /** The stored stage statuses by key (lead, inspection, quote, agreement, materials, install, closeout, paid). */
  stages: Partial<Record<string, StageState>>;
  /** The states of the job's quote versions. */
  quoteStates: readonly QuoteState[];
  /** Closeout records (A12a): the physical completion is recorded; the job is closed. */
  physicalComplete: boolean;
  closed: boolean;
  /** The retirement reason when the job is retired, else null. */
  retiredReason: string | null;
}

/**
 * Readings (each one line):
 *  - Retired with the reason "completed" is Follow Up; any other retirement is Lost & Dead.
 *  - Follow Up is paid (stage Paid done) and closed (closed record): the warranty and follow-up period.
 *  - A stage counts once it is not "not_started" (held included), except Paid, which counts only when done.
 *  - Proposal is a quote version issued to the customer and not yet accepted; an accepted version is Agreement.
 *  - Opportunity Leads is an unfiled inquiry with no job (A19): a Project is never in it.
 */
export function deriveStep(i: StepInput): Step {
  if (i.retiredReason !== null) return i.retiredReason === "completed" ? "follow-up" : "lost-dead";
  const reached = (k: string) => (i.stages[k] ?? "not_started") !== "not_started";
  const has = (s: QuoteState) => i.quoteStates.includes(s);
  if (i.stages.paid === "done") return i.closed ? "follow-up" : "paid";
  if (reached("closeout") || i.physicalComplete) return "closeout";
  if (reached("install")) return "install";
  if (reached("materials")) return "materials";
  if (reached("agreement") || has("accepted")) return "agreement";
  if (has("issued")) return "proposal";
  if (reached("quote") || i.quoteStates.length > 0) return "quote";
  if (reached("inspection")) return "inspection";
  return "leads";
}

/** "P-1001". */
export const formatJobNumber = (n: number): string => `P-${n}`;
