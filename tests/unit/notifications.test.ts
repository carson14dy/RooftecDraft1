import { describe, expect, it } from "vitest";

import { type Actor, type Role } from "../../server/authorize";
import { backupNotice } from "../../server/backups";
import { kindOf, mayReceive, NOTICE_KINDS, type NoticePayload } from "../../server/notifications";
import { words } from "../../server/words";

const W = words();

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
        const text = k.text(p, W, "en");
        expect(text, k.key).not.toMatch(/\$\s?\d/);
        expect(text, k.key).not.toMatch(/\d{4,}/);
        expect(text, k.key).not.toMatch(/9,?250|450/);
      }
      expect(k.href(hostile) ?? "", k.key).not.toMatch(/\$/);
    }
    expect(kindOf("quote_waiting_approval")!.text(hostile, W, "en")).toBe("Quote version 3 on job P-12 is waiting for approval.");
    expect(kindOf("quote_decision")!.text({ ...hostile, decision: "returned" }, W, "en")).toBe("Quote version 3 on job P-12 was returned for changes.");
  });

  it("words every kind in Español for an Español reader, with the job and version numbers as they are", () => {
    const p = { projectId: "p", jobNumber: "P-12", versionNumber: 1 } as NoticePayload;
    expect(kindOf("quote_waiting_approval")!.text(p, W, "es")).toBe("La versión 1 de la cotización del trabajo P-12 espera aprobación.");
    expect(kindOf("change_order_waiting")!.text(p, W, "es")).toBe("Una orden de cambio del trabajo P-12 espera aprobación.");
    expect(kindOf("quote_decision")!.text({ ...p, decision: "approved" }, W, "es")).toBe("Se aprobó la versión 1 de la cotización del trabajo P-12.");
    expect(kindOf("quote_decision")!.text({ ...p, decision: "returned" }, W, "es")).toMatch(/^Se devolvió la versión 1 de la cotización del trabajo P-12/);
    expect(kindOf("change_order_decision")!.text({ ...p, decision: "returned" }, W, "es")).toMatch(/^Se devolvió una orden de cambio del trabajo P-12/);
    for (const k of NOTICE_KINDS.filter((x) => x.key !== "backup")) {
      for (const d of ["approved", "returned"]) {
        expect(k.text({ ...p, decision: d }, W, "es"), k.key).not.toMatch(/\b(Quote|change order|waiting|approved|returned|job)\b/);
      }
    }
  });

  it("a value the payload lacks reads as the word for unknown, never as zero", () => {
    expect(kindOf("quote_waiting_approval")!.text({}, W, "en")).toBe("Quote version unknown on job unknown is waiting for approval.");
  });

  it("words the backup notice from its code in both languages", () => {
    const code = (runs: Parameters<typeof backupNotice>[0]) => backupNotice(runs, new Date("2026-11-07T15:00:00Z"));
    expect(code([]).code).toBe("none");
    expect(code([{ status: "failed", startedAt: "2026-11-07T10:00:00Z", finishedAt: "2026-11-07T10:05:00Z", encrypted: false, offsite: false, reason: "an offsite copy failed" }])).toMatchObject({
      code: "failed_reason",
      values: ["2026-11-07 10:05 UTC", "an offsite copy failed"],
    });
    expect(W.wordFor("app.notice-backup-failed-reason", "es", ["2026-11-07 10:05 UTC", "an offsite copy failed"])).toBe("La última copia de seguridad falló (2026-11-07 10:05 UTC): an offsite copy failed.");
    expect(W.wordFor("app.notice-backup-none", "es")).toMatch(/^Todavía no se ha hecho ninguna copia de seguridad/);
  });
});
