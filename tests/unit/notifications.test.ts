import { describe, expect, it } from "vitest";

import { type Actor, type Role } from "../../server/authorize";
import { kindOf, mayReceive, NOTICE_KINDS, type NoticePayload } from "../../server/notifications";

// A20a: the registry of notice kinds. Who receives a kind comes from the real access check (can()), and no kind's text holds an amount.

const actor = (role: Role, over: Partial<Actor> = {}): Actor => ({
  userId: `u-${role}`, companyId: "c", membershipId: `m-${role}`, role, readinessGrant: false, internalCostGrant: false, historyConfirmGrant: false, stored: { roleChanges: {}, added: {} }, ...over,
});
const ROLES: Role[] = ["owner_admin", "project_manager", "estimator", "general_contractor", "crew"];
const who = (key: string) => ROLES.filter((r) => mayReceive(actor(r), kindOf(key)!));

describe("A20a: the notice registry", () => {
  it("names every kind once, with the actions a recipient must hold", () => {
    const keys = NOTICE_KINDS.map((k) => k.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const k of NOTICE_KINDS) {
      expect(k.receive.length, k.key).toBeGreaterThan(0);
      expect(k.label.length, k.key).toBeGreaterThan(3);
    }
    expect(keys).toEqual(expect.arrayContaining(["quote_waiting_approval", "change_order_waiting", "quote_decision", "change_order_decision", "backup"]));
  });

  it("gives the quote approval notice to the Owner/Admin and the Project manager, the change-order one to the Owner/Admin alone, the backup one to the Owner/Admin", () => {
    expect(who("quote_waiting_approval")).toEqual(["owner_admin", "project_manager"]);
    expect(who("change_order_waiting")).toEqual(["owner_admin"]);
    expect(who("backup")).toEqual(["owner_admin"]);
    expect(who("quote_decision")).not.toContain("crew");
    expect(who("change_order_decision")).not.toContain("crew");
  });

  it("follows the stored access, not a role list; a fixed lock cannot be added to", () => {
    const decision = kindOf("quote_decision")!;
    expect(mayReceive(actor("estimator"), decision)).toBe(true);
    expect(mayReceive(actor("estimator", { stored: { roleChanges: { quote: "none" }, added: {} } }), decision)).toBe(false);
    // Approving a quote version is a fixed lock (Owner/Admin and Project manager): an added permission does not open it.
    expect(mayReceive(actor("estimator", { stored: { roleChanges: {}, added: { approve: "full" } } }), kindOf("quote_waiting_approval")!)).toBe(false);
  });

  it("builds text with no amount, even when the payload carries money keys", () => {
    const hostile = { projectId: "p", jobNumber: "P-12", versionNumber: 3, decision: "approved", total: "$9,250.00", amount: 925000, rate: "$450", commission: "$100" } as NoticePayload;
    for (const k of NOTICE_KINDS) {
      for (const p of [hostile, { ...hostile, decision: "returned" }, {}]) {
        const text = k.text(p);
        expect(text, k.key).not.toMatch(/\$\s?\d/);
        expect(text, k.key).not.toMatch(/\d{4,}/);
        expect(text, k.key).not.toMatch(/9,?250|450/);
      }
      expect(k.href(hostile) ?? "", k.key).not.toMatch(/\$/);
    }
    expect(kindOf("quote_waiting_approval")!.text(hostile)).toBe("Quote version 3 on job P-12 is waiting for approval.");
    expect(kindOf("quote_decision")!.text({ ...hostile, decision: "returned" })).toBe("Quote version 3 on job P-12 was returned for changes.");
  });
});
