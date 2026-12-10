import type pg from "pg";
import { describe, expect, it } from "vitest";

import { type Action, type Actor, can } from "../../server/authorize";
import { registerApprovalRoutes } from "../../server/approvals";

// A26: GET /api/home/approvals sends a group only to a person who holds the action of the route that acts on it. Pure: the handler runs against a
// stub client that finds no rows, so what is asserted is which groups are present, not what they hold. Synthetic actors only.

const GROUPS: Array<[group: "approvals" | "changeOrders" | "drafts", action: Action]> = [
  ["approvals", "estimate.approve"],
  ["changeOrders", "changeorder.approve"],
  ["drafts", "estimate.prepare"],
];

const actor = (role: Actor["role"], stored?: Actor["stored"]): Actor => ({
  userId: "u", companyId: "c", membershipId: "m", role, readinessGrant: false, internalCostGrant: false, historyConfirmGrant: false, ...(stored ? { stored } : {}),
});

async function groupsOf(a: Actor): Promise<string[]> {
  let handler!: (req: unknown, actor: Actor, c: pg.PoolClient) => Promise<{ body: Record<string, unknown> }>;
  let gate: Action | undefined;
  registerApprovalRoutes({ get: (_path: string, h: unknown) => { handler = h as typeof handler; } } as never, ((action: Action, h: unknown) => { gate = action; return h; }) as never);
  expect(gate).toBe("project.read");
  const c = { query: async () => ({ rows: [] }) } as unknown as pg.PoolClient;
  return Object.keys((await handler({}, a, c)).body).sort();
}

describe("A26: the Approvals groups follow the acting permissions", () => {
  it("each group is present exactly when the person's actions include the one that acts on it", async () => {
    for (const role of ["owner_admin", "project_manager", "estimator", "general_contractor"] as const) {
      const a = actor(role);
      const expected = GROUPS.filter(([, action]) => can(a, action)).map(([g]) => g).sort();
      expect(await groupsOf(a), role).toEqual(expected);
    }
  });

  it("the defaults: the Owner or an Admin all three, the Project manager approvals and drafts, Sales drafts, the General contractor none", async () => {
    expect(await groupsOf(actor("owner_admin"))).toEqual(["approvals", "changeOrders", "drafts"]);
    expect(await groupsOf(actor("project_manager"))).toEqual(["approvals", "drafts"]);
    expect(await groupsOf(actor("estimator"))).toEqual(["drafts"]);
    expect(await groupsOf(actor("general_contractor"))).toEqual([]);
  });

  it("an action the person holds opens its group, and the group goes with the action (a change order is the Owner's or an Admin's alone)", async () => {
    const pm = actor("project_manager");
    expect(can(pm, "estimate.approve")).toBe(true);
    expect(can(pm, "changeorder.approve")).toBe(false);
    expect(await groupsOf(pm)).toContain("approvals");
    expect(await groupsOf(pm)).not.toContain("changeOrders");
  });

  it("a stored grant or change cannot open a group: estimate.approve and changeorder.approve are fixed locks, and the quote area is a fixed cell for the General contractor and Sales", async () => {
    const attempts: Array<Actor["stored"]> = [
      { added: { approve: "full", quote: "full", "quote-approve": "full" } },
      { roleChanges: { approve: "full", quote: "full", "quote-approve": "full" } },
      { added: { quote: "read" }, roleChanges: { quote: "full" } },
    ];
    for (const stored of attempts) {
      expect(await groupsOf(actor("general_contractor", stored)), JSON.stringify(stored)).toEqual([]);
      expect(await groupsOf(actor("estimator", stored)), JSON.stringify(stored)).toEqual(["drafts"]);
      expect(can(actor("general_contractor", stored), "estimate.approve")).toBe(false);
      expect(can(actor("estimator", stored), "changeorder.approve")).toBe(false);
    }
  });
});
