import { STEP_GROUPS, STEPS } from "@rooftec/domain";
import { describe, expect, it } from "vitest";

import { contractFigure, countSteps, pipelineGroups } from "../../server/dashboard-cards";

// A25a: the pure parts of the Dashboard's cards.
describe("dashboard cards", () => {
  it("counts every step, zero for a step with no job", () => {
    const n = countSteps(["leads", "leads", "quote", "lost-dead"]);
    expect(Object.keys(n)).toEqual([...STEPS]);
    expect(n).toMatchObject({ leads: 2, quote: 1, "lost-dead": 1, install: 0 });
  });

  it("groups the steps as the Pipeline tab does, each group the sum of its steps, Lost & Dead on its own", () => {
    const groups = pipelineGroups({ "opportunity-leads": 3, leads: 2, inspection: 1, quote: 4, proposal: 1, "lost-dead": 5 });
    expect(groups.map((g) => g.key)).toEqual(STEP_GROUPS.map((g) => g.key));
    expect(groups.find((g) => g.key === "leads")).toMatchObject({ now: 6, steps: [{ step: "opportunity-leads", jobs: 3 }, { step: "leads", jobs: 2 }, { step: "inspection", jobs: 1 }] });
    expect(groups.find((g) => g.key === "bids")!.now).toBe(5);
    expect(groups.find((g) => g.key === "agreement")!.now).toBe(0);
    expect(groups.find((g) => g.key === "lost-dead")).toMatchObject({ now: 5, steps: [{ step: "lost-dead", jobs: 5 }] });
  });

  it("a job with no contract is unknown, never zero; a known one keeps its cents and a word", () => {
    expect(contractFigure(null)).toEqual({ contractCents: null, contractWord: "unknown" });
    expect(contractFigure(1000000n)).toEqual({ contractCents: 1000000, contractWord: "$10,000.00 contract" });
  });
});
