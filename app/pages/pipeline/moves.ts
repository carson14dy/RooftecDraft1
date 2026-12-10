// The Pipeline's moves (A27b): who may move or retire a job, where a board drop lands, and what the Move sheet (the design's P-23) shows.
// Pure: no I/O. What a move writes is decided by planMove (packages/domain/src/moves.ts) and, for real, by the server (POST /api/pipeline/:id/move);
// the page calls planMove only to preview: which steps are locked, and what stays open. The server derives again and decides.
import { MOVE_STAGES, planMove, STEP_GROUPS, STEP_LABELS, STEPS, type MoveResult, type MoveStage, type Step, type StepInput } from "@rooftec/domain";

/** The step colours (the design's own table: the tree's ticks and bars, the Move sheet's swatches). */
export const STEP_COLOR: Record<Step, string> = {
  "opportunity-leads": "#2E6BFF", leads: "#7A1FC2", inspection: "#FF6800", quote: "#FFBA0A", proposal: "#00A0A8", agreement: "#10236C",
  materials: "#6B4A27", install: "#B3381C", closeout: "#977909", paid: "#0FA14A", "follow-up": "#FF6FB5", "lost-dead": "#7C7C82",
};

/** What a role may do on the Pipeline, as the server's gates read it (server/job-scope.ts): the Owner/Admin and the Project manager move any step; the General contractor only between Materials and Closeout; Sales (at default permissions) and Crew none. */
export type MoveMay = "all" | "back" | "none";
export const moveMay = (role: string | undefined): MoveMay => (role === "owner_admin" || role === "project_manager" ? "all" : role === "general_contractor" ? "back" : "none");
/** Retire and restore are the stage-1 writes of the Owner/Admin and the Project manager; the General contractor edits no retirement. */
export const mayRetire = (role: string | undefined): boolean => role === "owner_admin" || role === "project_manager";

export const GC_STEPS: readonly Step[] = ["materials", "install", "closeout"];
/** The step a card dropped on a column lands on first: the column's first step a move can reach. Lost & Dead is a retire, not a move. */
export const DROP_STEP: Readonly<Record<string, Step | null>> = { leads: "leads", bids: "quote", agreement: "agreement", install: "materials", closeout: "closeout", "lost-dead": null };
export const groupOf = (step: string): string => STEP_GROUPS.find((g) => (g.steps as readonly string[]).includes(step))?.key ?? "";

/** The job's own role gate on the Move sheet and the board: may this person move a job that is at `current`? */
export function mayMoveFrom(role: string | undefined, current: string): boolean {
  const may = moveMay(role);
  return may === "all" || (may === "back" && (GC_STEPS as readonly string[]).includes(current));
}

const STAGE_WORD: Record<MoveStage, string> = { lead: "Leads", inspection: "Inspection", quote: "Quote", agreement: "Agreement", materials: "Materials", install: "Install", closeout: "Closeout", paid: "Paid" };
export const stageWord = (s: MoveStage): string => STAGE_WORD[s];

/** The job as read for the preview. Stage states and the retirement come from GET /api/projects/:id; its quote versions and closeout records are not in that answer, so the preview reads none (the server reads them). */
export interface PreviewInput { stages: StepInput["stages"]; retiredReason: string | null }
const EMPTY: StepInput = { stages: {}, quoteStates: [], physicalComplete: false, closed: false, retiredReason: null };
const inputOf = (p: PreviewInput | null): StepInput => ({ ...EMPTY, stages: p?.stages ?? {}, retiredReason: p?.retiredReason ?? null });

/** The preview of moving to `target`: planMove on what the page has. The refusals that need the quote versions or closeout records ("pinned") cannot be known here, and are left to the server. */
export function previewMove(p: PreviewInput | null, target: Step): MoveResult {
  const plan = planMove(inputOf(p), target);
  if ("refused" in plan && plan.refused.code === "pinned") return { writes: [], staysOpen: [] };
  if ("refused" in plan && plan.refused.code === "resets_stage" && !p) return { writes: [], staysOpen: [] };
  return plan;
}

const SHORT: Record<string, string> = {
  not_stage_step: "Not a step to move to.", needs_quote: "Issue the quote from the Quote tab.", needs_payment: "Follows the payments.", closeout_step: "Follows the closeout.",
  needs_retire: "Use Retire.", retired: "Restore it first.",
};

/** Why `target` cannot be chosen, or "" when it can. Role first, then the domain's own refusal (the same codes the server answers with). */
export function lockText(role: string | undefined, current: string, target: Step, p: PreviewInput | null): string {
  const may = moveMay(role);
  if (may === "none") return "Moving a job is for the Owner, an Admin or the Project manager.";
  if (may === "back" && (!(GC_STEPS as readonly string[]).includes(target) || !(GC_STEPS as readonly string[]).includes(current))) return "You move a job only between Materials, Install and Closeout.";
  const plan = previewMove(p, target);
  if ("refused" in plan) return plan.refused.code === "resets_stage" && plan.refused.stage ? `Would reset the ${STAGE_WORD[plan.refused.stage]} stage.` : SHORT[plan.refused.code] ?? plan.refused.message;
  return "";
}

/** The Move sheet's step list (the design's kitM.steps): every step in order, the current one marked, a locked one with its reason. */
export function moveSteps(role: string | undefined, current: string, chosen: string, p: PreviewInput | null, pick: (s: Step) => void) {
  return STEPS.map((s) => {
    const why = s === current ? "" : lockText(role, current, s, p);
    const on = chosen === s;
    return { id: s, label: STEP_LABELS[s] + (s === current ? " (now)" : ""), pressed: on ? "true" : "false", lock: !!why, lockText: why, color: "background:" + STEP_COLOR[s], pick: () => { if (!why) pick(s); } };
  });
}

/**
 * "What stays open" for the chosen step: the earlier stages that are not done (planMove's staysOpen), worded for the sheet, then each
 * in-progress stage a move back puts back to not started (planMove's writes to not_started), so the sheet shows every write that undoes work.
 */
export function staysOpenLines(p: PreviewInput | null, target: string): string[] {
  if (!p || !target || !(STEPS as readonly string[]).includes(target)) return [];
  const plan = previewMove(p, target as Step);
  if ("refused" in plan) return [];
  const open = plan.staysOpen.filter((k) => (MOVE_STAGES as readonly string[]).includes(k)).map((k) => `${STAGE_WORD[k]} is not done.`);
  return [...open, ...plan.writes.filter((w) => w.state === "not_started").map((w) => `Goes back to not started: ${STAGE_WORD[w.stage]}`)];
}
