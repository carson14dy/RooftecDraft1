import { describe, expect, it } from "vitest";

import { PIN_STEPS } from "../../app/map/pack";
import { deriveStep, formatJobNumber, STEP_GROUPS, STEP_LABELS, STEPS, type StepInput } from "../../packages/domain/src/steps";

// The 12-step track (A17). Synthetic jobs: the design's sample jobs carry a step but not the stored inputs it comes from.
const job = (o: Partial<StepInput> & { stages?: StepInput["stages"] } = {}): StepInput => ({ stages: {}, quoteStates: [], physicalComplete: false, closed: false, retiredReason: null, ...o });

describe("the steps and their groups", () => {
  it("are the twelve of the design, in the map pack's order", () => {
    expect(STEPS).toEqual(PIN_STEPS);
    expect(Object.keys(STEP_LABELS)).toEqual([...STEPS]);
  });
  it("group every step once, in order, with the exit last", () => {
    expect(STEP_GROUPS.flatMap((g) => g.steps)).toEqual([...STEPS]);
    expect(STEP_GROUPS.map((g) => g.label)).toEqual(["Leads", "Bids", "Agreement", "Install", "Closeout", "Lost & Dead"]);
  });
  it("formats a job number", () => expect(formatJobNumber(1001)).toBe("P-1001"));
});

describe("deriveStep", () => {
  const cases: [string, StepInput, string][] = [
    ["a new lead", job({ stages: { lead: "in_progress" } }), "leads"],
    ["an inspection started", job({ stages: { lead: "done", inspection: "in_progress" } }), "inspection"],
    ["a draft quote", job({ stages: { lead: "done", inspection: "done" }, quoteStates: ["draft"] }), "quote"],
    ["an approved quote not yet sent", job({ quoteStates: ["approved"] }), "quote"],
    ["a quote sent to the customer", job({ stages: { quote: "done" }, quoteStates: ["returned", "issued"] }), "proposal"],
    ["a declined quote", job({ quoteStates: ["declined"] }), "quote"],
    ["an accepted quote", job({ quoteStates: ["accepted"] }), "agreement"],
    ["an agreement started", job({ stages: { quote: "done", agreement: "in_progress" } }), "agreement"],
    ["materials on hold", job({ stages: { agreement: "done", materials: "held" } }), "materials"],
    ["install under way", job({ stages: { agreement: "done", materials: "done", install: "in_progress" } }), "install"],
    ["install done, closeout not started", job({ stages: { materials: "done", install: "done" } }), "install"],
    ["closeout started", job({ stages: { install: "done", closeout: "in_progress" } }), "closeout"],
    ["physical completion recorded", job({ stages: { install: "done" }, physicalComplete: true }), "closeout"],
    ["paid in full, not closed", job({ stages: { closeout: "done", paid: "done" }, physicalComplete: true }), "paid"],
    ["payments coming in", job({ stages: { closeout: "done", paid: "in_progress" } }), "closeout"],
    ["paid and closed", job({ stages: { closeout: "done", paid: "done" }, physicalComplete: true, closed: true }), "follow-up"],
    ["retired as lost", job({ stages: { inspection: "done" }, retiredReason: "lost_to_competitor" }), "lost-dead"],
    ["retired as completed", job({ stages: { paid: "done" }, retiredReason: "completed" }), "follow-up"],
  ];
  it.each(cases)("%s is %s", (_n, input, step) => expect(deriveStep(input)).toBe(step));

  it("never puts a job in Opportunity Leads (an unfiled inquiry has no job)", () => {
    for (const [, input] of cases) expect(deriveStep(input)).not.toBe("opportunity-leads");
  });
});
