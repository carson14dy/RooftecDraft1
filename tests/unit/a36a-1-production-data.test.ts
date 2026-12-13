import { describe, expect, it } from "vitest";

import { gcMayWrite, mayDoAction } from "../../app/pages/project/access";
import { gcMayWrite as closeoutGcMayWrite, mayDoAction as closeoutMayDoAction } from "../../app/pages/project/closeout/data";
import { opensPage, productionReads } from "../../app/pages/project/production/data";

// A36a-1 screen: which reads the Production page asks, by the key the server checks (GET /api/me/access), and who writes (the General contractor's count rule). Synthetic values only.
const area = (a: string, level: string, partial: string[] = []) => ({ area: a, level, partial });
const ALL = ["pipeline", "production", "permitRecord"];
const access = (levels: Record<string, string>) => ALL.map((a) => area(a, levels[a] ?? "none"));

describe("the shared access helpers", () => {
  it("are the ones the Closeout page uses", () => {
    expect(closeoutGcMayWrite).toBe(gcMayWrite);
    expect(closeoutMayDoAction).toBe(mayDoAction);
  });
  it("answer the count rule: assigned writes, the only General contractor writes, two or more do not, an unread assignment keeps the controls", () => {
    expect(gcMayWrite({ assignedToMe: true, generalContractors: 3 })).toBe(true);
    expect(gcMayWrite({ assignedToMe: false, generalContractors: 1 })).toBe(true);
    expect(gcMayWrite({ assignedToMe: false, generalContractors: 2 })).toBe(false);
    expect(gcMayWrite({ assignedToMe: false, generalContractors: null })).toBe(false);
    expect(gcMayWrite({ assignedToMe: null, generalContractors: null })).toBe(true);
    expect(mayDoAction([area("production", "read", ["sitereview.record"])], "production", "sitereview.record")).toBe(true);
    expect(mayDoAction([area("production", "read")], "production", "schedule.manage")).toBe(false);
  });
});

describe("the reads the page asks", () => {
  it("asks the schedule and the work orders (permit.read) when the Production or the Permit record area opens, and not otherwise", () => {
    expect(productionReads(access({ production: "read", pipeline: "full" }), "project_manager")).toMatchObject({ schedule: true, workOrders: true });
    expect(productionReads(access({ permitRecord: "read", pipeline: "full" }), "estimator")).toMatchObject({ schedule: true, workOrders: true });
    expect(productionReads(access({ pipeline: "full" }), "estimator")).toMatchObject({ schedule: false, workOrders: false });
    expect(productionReads(access({ production: "none", permitRecord: "none", pipeline: "full" }), "general_contractor")).toMatchObject({ schedule: false, workOrders: false });
  });

  it("asks the work days (project.read) by the Pipeline area, for an office role only", () => {
    expect(productionReads(access({ pipeline: "read", production: "read" }), "general_contractor").workDays).toBe(true);
    expect(productionReads(access({ production: "read" }), "general_contractor").workDays).toBe(false);
    expect(productionReads(access({ pipeline: "full", production: "full" }), "crew").workDays).toBe(false);
  });

  it("asks readiness and the crew assignment by role, since no area exposes them, and fails closed for a role that holds neither", () => {
    expect(productionReads(access({ production: "full" }), "owner_admin")).toMatchObject({ readiness: true, crew: true });
    expect(productionReads(access({ production: "read" }), "project_manager")).toMatchObject({ readiness: true, crew: true });
    expect(productionReads(access({ production: "full" }), "general_contractor")).toMatchObject({ readiness: true, crew: true });
    // Sales: readiness only through the readiness grant, which the server decides (a refusal reads "not read"); never the crew assignment.
    expect(productionReads(access({ production: "read", pipeline: "read" }), "estimator")).toMatchObject({ readiness: true, crew: false });
    expect(productionReads(access({ production: "full", pipeline: "full" }), "crew")).toEqual({ readiness: false, schedule: false, workOrders: false, workDays: false, crew: false, permit: false });
  });

  it("falls back to the role when the access answer is not read", () => {
    expect(productionReads(null, "owner_admin")).toEqual({ readiness: true, schedule: true, workOrders: true, workDays: true, crew: true, permit: true });
    expect(productionReads(undefined, "crew")).toEqual({ readiness: false, schedule: false, workOrders: false, workDays: false, crew: false, permit: false });
  });

  it("opens the page for every office role and not for Crew", () => {
    expect(["owner_admin", "project_manager", "estimator", "general_contractor"].every(opensPage)).toBe(true);
    expect(opensPage("crew")).toBe(false);
  });
});
