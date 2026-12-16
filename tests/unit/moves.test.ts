import { describe, expect, it } from "vitest";

import { deriveStep, MOVE_STAGES, MOVE_TARGETS, planMove, type StageState, type Step, type StepInput } from "../../packages/domain/src/index";

// A27b: the pure step-to-stage-writes function. Synthetic inputs.
const K = MOVE_STAGES;
const at = (k: number, over: Partial<Record<string, StageState>> = {}): Partial<Record<string, StageState>> =>
  ({ ...Object.fromEntries(K.map((s, i) => [s, i < k ? "done" : i === k ? "in_progress" : "not_started"])), ...over }) as never;
const job = (o: Partial<StepInput> = {}): StepInput => ({ stages: at(0), quoteStates: [], physicalComplete: false, closed: false, retiredReason: null, ...o });
const apply = (i: StepInput, writes: { stage: string; state: StageState }[]): StepInput => ({ ...i, stages: { ...i.stages, ...Object.fromEntries(writes.map((w) => [w.stage, w.state])) } });

describe("planMove", () => {
  it("every stage-reachable target, from every other stage-reachable start, derives to the target or is refused with a reason", () => {
    for (let from = 0; from < K.length; from++) {
      for (const target of MOVE_TARGETS) {
        const start = job({ stages: from === 7 ? at(7, { paid: "done" }) : at(from) });
        const r = planMove(start, target);
        if ("refused" in r) {
          expect(r.refused.message.length).toBeGreaterThan(0);
          continue;
        }
        expect(deriveStep(apply(start, r.writes)), `${deriveStep(start)} -> ${target}`).toBe(target);
      }
    }
  });
  it("a forward move starts the target and leaves every earlier stage exactly as it is, listing the open ones", () => {
    expect(planMove(job(), "quote")).toEqual({ writes: [{ stage: "quote", state: "in_progress" }], staysOpen: ["lead", "inspection"] });
    expect(planMove(job({ stages: at(4) }), "install")).toEqual({ writes: [{ stage: "install", state: "in_progress" }], staysOpen: ["materials"] });
    expect(planMove(job({ stages: { lead: "in_progress", inspection: "held" } }), "agreement")).toEqual({
      writes: [{ stage: "agreement", state: "in_progress" }],
      staysOpen: ["lead", "quote"],
    });
  });
  it("never writes a stage before the target, and never pays (paid is only ever put back to not started)", () => {
    for (let from = 0; from < K.length; from++) {
      for (const target of MOVE_TARGETS) {
        const r = planMove(job({ stages: from === 7 ? at(7, { paid: "done" }) : at(from) }), target);
        if ("refused" in r) continue;
        const idx = target === "leads" ? 0 : K.indexOf(target as never);
        for (const w of r.writes) expect(K.indexOf(w.stage)).toBeGreaterThanOrEqual(idx);
        expect(r.writes.some((w) => w.stage === "paid" && w.state !== "not_started")).toBe(false);
      }
    }
  });
  it("refuses Paid: a move never pays", () => {
    expect(planMove(job({ stages: at(6) }), "paid")).toMatchObject({ refused: { code: "needs_payment" } });
  });
  it("a backward move puts in-progress stages back to not started and leaves the target as it is", () => {
    const start = job({ stages: { lead: "in_progress", inspection: "in_progress", quote: "in_progress", agreement: "in_progress" } });
    expect(planMove(start, "inspection")).toEqual({ writes: [{ stage: "quote", state: "not_started" }, { stage: "agreement", state: "not_started" }], staysOpen: ["lead"] });
    const r = planMove(job({ stages: { lead: "done", inspection: "done", quote: "in_progress" } }), "inspection");
    expect(r).toEqual({ writes: [{ stage: "quote", state: "not_started" }], staysOpen: [] });
  });
  it("a backward move over a done or held stage warns, names the stage and resets it", () => {
    const done = planMove(job({ stages: at(4, { quote: "done", agreement: "done" }) }), "inspection");
    expect(done).toMatchObject({ warnings: [{ code: "resets_stage", stage: "quote" }, { code: "resets_stage", stage: "agreement" }] });
    expect(done).toMatchObject({ writes: expect.arrayContaining([{ stage: "quote", state: "not_started" }]) });
    const held = planMove(job({ stages: { lead: "in_progress", agreement: "held" } }), "leads");
    expect(held).toMatchObject({ warnings: [{ code: "resets_stage", stage: "agreement" }], writes: [{ stage: "agreement", state: "not_started" }] });
    expect(JSON.stringify(held)).toContain("on hold");
    expect(planMove(job({ stages: at(7, { paid: "done" }) }), "closeout")).toMatchObject({ warnings: [{ code: "resets_stage", stage: "paid" }] });
  });
  it("refuses Opportunity Leads, Proposal and Paid; Follow Up and Lost & Dead warn and retire", () => {
    expect(planMove(job(), "opportunity-leads")).toMatchObject({ refused: { code: "not_stage_step" } });
    expect(planMove(job(), "proposal")).toMatchObject({ refused: { code: "needs_quote" } });
    const f = planMove(job(), "follow-up");
    expect(f).toMatchObject({ retire: "completed", writes: [], warnings: [{ code: "closeout_step" }] });
    expect(JSON.stringify(f)).toContain("closeout is not recorded");
    expect(planMove(job(), "lost-dead")).toMatchObject({ retire: "reason", warnings: [{ code: "needs_retire" }] });
    expect(planMove(job(), "lost-dead", true)).toEqual({ writes: [], staysOpen: [], retire: "reason" });
  });
  it("a retired job warns and is restored, then moved; one already at the step is left", () => {
    expect(planMove(job({ retiredReason: "lost" }), "inspection")).toMatchObject({ restore: true, warnings: [{ code: "retired" }], writes: [{ stage: "inspection", state: "in_progress" }] });
    expect(planMove(job({ retiredReason: "lost" }), "lost-dead")).toEqual({ writes: [], staysOpen: [] });
    expect(planMove(job({ retiredReason: "completed", stages: at(7, { paid: "done" }), closed: true }), "closeout")).toMatchObject({ restore: true, warnings: expect.any(Array) });
  });
  it("refuses a step a record pins the job past, naming where it is", () => {
    const quoted = job({ stages: { lead: "in_progress", quote: "in_progress" }, quoteStates: ["draft"] });
    expect(planMove(quoted, "leads")).toMatchObject({ refused: { code: "pinned" } });
    expect(planMove(job({ stages: { quote: "in_progress" }, quoteStates: ["accepted"] }), "quote")).toMatchObject({ refused: { code: "pinned" } });
    expect(planMove(job({ stages: { install: "in_progress" }, physicalComplete: true }), "install")).toMatchObject({ refused: { code: "pinned" } });
        // A draft quote still lets a forward move through.
    expect(planMove(quoted, "agreement")).toHaveProperty("writes");
  });
  it("a move to the step the job is at writes nothing", () => {
    for (const [i, s] of (["leads", "inspection", "quote", "agreement", "materials", "install", "closeout"] as Step[]).entries()) expect(planMove(job({ stages: at(i) }), s)).toMatchObject({ writes: [] });
  });
});
