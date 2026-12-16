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
 *   - A stage after K: in_progress goes back to not_started.
 *   - The result is derived again. When it is not K, a record pins the job to another step (an issued or accepted quote, a closeout
 *     record, a closed job) and the move is refused. The server derives again inside its transaction as the second check.
 *   - Refused outright: Opportunity Leads (no job), Proposal (an issued quote) and Paid (a move never pays).
 *
 * Warnings (Carson, 2026-12-16: a business refusal becomes a warning that asks for Acknowledge and never stops the Owner). The plan still
 * comes back, with `warnings` naming what the person must acknowledge, and the actions the server takes besides the stage writes:
 *   - retired: the job is retired. `restore` is set: the server restores it, then moves it.
 *   - needs_retire: Lost & Dead is a retire with a reason. `retire: "reason"` is set; with `reasonGiven` there is no warning.
 *   - closeout_step: Follow Up follows a paid and closed job. `retire: "completed"` is set (a completed retirement is Follow Up).
 *   - resets_stage: moving back puts a done or held stage back to not started. The write is in `writes`, the warning names the stage.
 */

export const MOVE_STAGES = ["lead", "inspection", "quote", "agreement", "materials", "install", "closeout", "paid"] as const;
export type MoveStage = (typeof MOVE_STAGES)[number];

/** The step each stage-reachable target is, with the stage that carries it. */
export const MOVE_TARGETS = ["leads", "inspection", "quote", "agreement", "materials", "install", "closeout"] as const satisfies readonly Step[];
export type MoveTarget = (typeof MOVE_TARGETS)[number];

export type MoveRefusalCode = "not_stage_step" | "needs_quote" | "needs_payment" | "pinned";

export interface StageWrite {
  stage: MoveStage;
  state: StageState;
}

/** A thing the person acknowledges before the move goes through; `values` are the facts that make the warning's fingerprint. */
export interface MoveWarning {
  code: "retired" | "needs_retire" | "closeout_step" | "resets_stage";
  message: string;
  stage?: MoveStage;
  values: Record<string, string | boolean>;
}

export type MoveResult =
  | { writes: StageWrite[]; staysOpen: MoveStage[]; warnings?: MoveWarning[]; restore?: true; retire?: "completed" | "reason" }
  | { refused: { code: MoveRefusalCode; message: string; stage?: MoveStage } };

const stateOf = (i: StepInput, k: MoveStage): StageState => i.stages[k] ?? "not_started";
const refuse = (code: MoveRefusalCode, message: string, stage?: MoveStage): MoveResult => ({ refused: stage ? { code, message, stage } : { code, message } });

/** The stages before the target that are still open (not started or in progress): the sheet lists them under "What stays open". */
function openBefore(input: StepInput, target: Step): MoveStage[] {
  const at = MOVE_STAGES.indexOf(target === "leads" ? "lead" : (target as MoveStage));
  return MOVE_STAGES.filter((k, i) => i < at && stateOf(input, k) !== "done" && stateOf(input, k) !== "held");
}

export function planMove(input: StepInput, target: Step, reasonGiven = false): MoveResult {
  if (target === "opportunity-leads") return refuse("not_stage_step", "Opportunity Leads are inquiries nobody has filed. A job cannot be moved there.");
  if (target === "proposal") return refuse("needs_quote", "Proposal is a quote issued to the customer. Issue the quote from the Quote tab.");
  if (target === "paid") return refuse("needs_payment", "Paid follows the payments. A move never pays a job: record the payments and it gets there.");

  const warnings: MoveWarning[] = [];
  let restore = false;
  let work = input;
  if (input.retiredReason !== null) {
    // Already at the target (retired as completed is Follow Up, any other retirement is Lost & Dead): nothing to restore or move.
    if (deriveStep(input) === target) return { writes: [], staysOpen: [] };
    warnings.push({ code: "retired", message: "This job is retired. Moving it restores it first, then moves it.", values: { reason: input.retiredReason } });
    restore = true;
    work = { ...input, retiredReason: null };
  }
  const result = (r: { writes: StageWrite[]; staysOpen: MoveStage[]; retire?: "completed" | "reason" }): MoveResult => ({
    ...r,
    ...(warnings.length ? { warnings } : {}),
    ...(restore ? { restore: true as const } : {}),
  });
  const current = deriveStep(work);

  if (target === "follow-up") {
    const paid = work.stages.paid === "done";
    const lacks = [...(work.closed ? [] : ["the closeout is not recorded"]), ...(paid ? [] : ["the payments are not complete"])];
    warnings.push({ code: "closeout_step", message: `Follow Up follows a paid and closed job, and ${lacks.join(" and ")}.`, values: { closed: work.closed, paid } });
    return result({ writes: [], staysOpen: [], retire: "completed" });
  }
  if (target === "lost-dead") {
    if (!reasonGiven) warnings.push({ code: "needs_retire", message: "Lost & Dead is a retire, and it needs a reason. No reason was given.", values: { step: current } });
    return result({ writes: [], staysOpen: [], retire: "reason" });
  }
  if (current === target) return result({ writes: [], staysOpen: openBefore(work, target) });

  const at = MOVE_STAGES.indexOf(target === "leads" ? "lead" : (target as MoveStage));
  const writes: StageWrite[] = [];
  for (const [i, stage] of MOVE_STAGES.entries()) {
    const now = stateOf(work, stage);
    if (i === at) {
      if (now === "not_started") writes.push({ stage, state: "in_progress" });
    } else if (i > at) {
      if (now === "in_progress") writes.push({ stage, state: "not_started" });
      else if (now === "done" || now === "held") {
        writes.push({ stage, state: "not_started" });
        warnings.push({ code: "resets_stage", message: `Moving back to ${STEP_LABELS[target]} resets the ${stage} stage, which is ${now === "done" ? "done" : "on hold"}.`, stage, values: { stage, state: now } });
      }
    }
  }

  const after: Partial<Record<string, StageState>> = { ...work.stages };
  for (const w of writes) after[w.stage] = w.state;
  const got = deriveStep({ ...work, stages: after });
  if (got !== target) return refuse("pinned", `A record keeps this job at ${STEP_LABELS[got]}, so it cannot be moved to ${STEP_LABELS[target]}.`);
  return result({ writes, staysOpen: openBefore(work, target) });
}
