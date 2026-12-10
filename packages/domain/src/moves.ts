import { deriveStep, STEP_LABELS, type StageState, type Step, type StepInput } from "./steps";

/**
 * Moving a job to a step (A27b). Pure: the whole deriveStep input and a target step in, the stage writes that make the job derive to
 * that step out, or a refusal that names the reason. A step is never stored; a move writes stage statuses only (CG1, invariant 10).
 *
 * Readings (2026-12-10; the design's P-23: "Moving a job never signs, pays, delivers or readies it"), the writes of a move to the
 * stage-reachable step K (leads, inspection, quote, agreement, materials, install, closeout), the stages in order lead, inspection, quote,
 * agreement, materials, install, closeout, paid:
 *   - A stage before K is never written. The open ones (not_started or in_progress) come back as staysOpen, for the sheet's "What stays open".
 *   - K itself: not_started becomes in_progress. In progress, held and done are left as they are.
 *   - A stage after K: in_progress goes back to not_started. A done or held one is never reset: the move is refused and names the stage.
 *   - The result is derived again. When it is not K, a record pins the job to another step (an issued or accepted quote, a closeout
 *     record, a closed job) and the move is refused. The server derives again inside its transaction as the second check.
 *   - Refused outright: Opportunity Leads (no job), Proposal (an issued quote), Paid (a move never pays), Follow Up (a completed retirement
 *     or a closed job) and Lost & Dead (a retire, with a reason), and any move of a retired job (restore it first).
 */

export const MOVE_STAGES = ["lead", "inspection", "quote", "agreement", "materials", "install", "closeout", "paid"] as const;
export type MoveStage = (typeof MOVE_STAGES)[number];

/** The step each stage-reachable target is, with the stage that carries it. */
export const MOVE_TARGETS = ["leads", "inspection", "quote", "agreement", "materials", "install", "closeout"] as const satisfies readonly Step[];
export type MoveTarget = (typeof MOVE_TARGETS)[number];

export type MoveRefusalCode = "retired" | "not_stage_step" | "needs_quote" | "needs_payment" | "needs_retire" | "closeout_step" | "resets_stage" | "pinned";

export interface StageWrite {
  stage: MoveStage;
  state: StageState;
}

export type MoveResult = { writes: StageWrite[]; staysOpen: MoveStage[] } | { refused: { code: MoveRefusalCode; message: string; stage?: MoveStage } };

const stateOf = (i: StepInput, k: MoveStage): StageState => i.stages[k] ?? "not_started";
const refuse = (code: MoveRefusalCode, message: string, stage?: MoveStage): MoveResult => ({ refused: stage ? { code, message, stage } : { code, message } });

/** The stages before the target that are still open (not started or in progress): the sheet lists them under "What stays open". */
function openBefore(input: StepInput, target: Step): MoveStage[] {
  const at = MOVE_STAGES.indexOf(target === "leads" ? "lead" : (target as MoveStage));
  return MOVE_STAGES.filter((k, i) => i < at && stateOf(input, k) !== "done" && stateOf(input, k) !== "held");
}

export function planMove(input: StepInput, target: Step): MoveResult {
  const current = deriveStep(input);
  if (input.retiredReason !== null) return refuse("retired", "This job is retired. Restore it from the Archive before moving it.");
  if (target === "opportunity-leads") return refuse("not_stage_step", "Opportunity Leads are inquiries nobody has filed. A job cannot be moved there.");
  if (target === "proposal") return refuse("needs_quote", "Proposal is a quote issued to the customer. Issue the quote from the Quote tab.");
  if (target === "paid") return refuse("needs_payment", "Paid follows the payments. A move never pays a job: record the payments and it gets there.");
  if (target === "follow-up") return refuse("closeout_step", "Follow Up follows a paid and closed job. Record the closeout and the job gets there.");
  if (target === "lost-dead") return refuse("needs_retire", "Lost & Dead is a retire, with a reason. Use Retire.");
  if (current === target) return { writes: [], staysOpen: openBefore(input, target) };

  const at = MOVE_STAGES.indexOf(target === "leads" ? "lead" : (target as MoveStage));
  const writes: StageWrite[] = [];
  for (const [i, stage] of MOVE_STAGES.entries()) {
    const now = stateOf(input, stage);
    if (i === at) {
      if (now === "not_started") writes.push({ stage, state: "in_progress" });
    } else if (i > at) {
      if (now === "in_progress") writes.push({ stage, state: "not_started" });
      else if (now === "done" || now === "held") {
        return refuse("resets_stage", `Moving back to ${STEP_LABELS[target]} would reset the ${stage} stage, which is ${now === "done" ? "done" : "on hold"}.`, stage);
      }
    }
  }

  const after: Partial<Record<string, StageState>> = { ...input.stages };
  for (const w of writes) after[w.stage] = w.state;
  const got = deriveStep({ ...input, stages: after });
  if (got !== target) return refuse("pinned", `A record keeps this job at ${STEP_LABELS[got]}, so it cannot be moved to ${STEP_LABELS[target]}.`);
  return { writes, staysOpen: openBefore(input, target) };
}
