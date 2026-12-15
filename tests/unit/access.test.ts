import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { ACCESS_AREAS, ACCESS_TABLE, AREA_IDS, areaCell, balanceWord, cellLevel, effectiveLevel, FIXED_LOCKS, gcMayWriteAssigned, gcMayWriteJob, isOwnJob, JOB_NOT_ASSIGNED, type Level, mayAssignJob, MEMBER_ROLES, mayReadJobAmounts, mayReadPaymentMoney, mayReadScheduleAmounts, roleLabel, STORE_RULES, storeAllows, storeMax } from "@rooftec/domain";
import { describe, expect, it } from "vitest";

// @ts-expect-error the script is plain JavaScript
import { readAccessTable } from "../../scripts/gen-access.mjs";
import { ACTIONS, type Action, type Actor, AREA_ACTIONS, can, LOCKED_ACTIONS, mayManageJobs, type Role, roleDefaults, WITHHELD } from "../../server/authorize";
import { effectiveAccess, partialRights } from "../../server/permissions";

// The access matrix (plan A14): every area of the design's table and of Carson's rounds 6 to 27, each role, the fixed locks and
// the stored changes. tests/integration/a14-roles.test.ts calls the real routes; this file is the pure half.

const actor = (role: Role, extra: Partial<Actor> = {}): Actor => ({
  userId: "u",
  companyId: "c",
  membershipId: "m",
  role,
  readinessGrant: false,
  internalCostGrant: false,
  historyConfirmGrant: false,
  ...extra,
});
const LEVELS: Level[] = ["none", "read", "full"];
const SALES_PM_GC: Role[] = ["project_manager", "estimator", "general_contractor"];

describe("the design's access table", () => {
  it("is the generated list, and all 29 pinned artboards carry the same one", () => {
    const dir = "design/canvas/v1";
    const files = readdirSync(dir).filter((f) => f.endsWith(".dc.html") && f !== "Artboard-brj7.dc.html");
    const first = JSON.stringify(readAccessTable(join(dir, "Artboard-brj7.dc.html")));
    expect(first).toBe(JSON.stringify(ACCESS_TABLE));
    let compared = 0;
    for (const f of files) {
      try {
        expect(JSON.stringify(readAccessTable(join(dir, f))), f).toBe(first);
        compared += 1;
      } catch (e) {
        if (String((e as Error).message).startsWith("gen-access: no ACCESS list")) continue;
        throw e;
      }
    }
    expect(compared).toBeGreaterThanOrEqual(27);
  });

  it("lists 28 design areas and the rounds 6 to 27 areas, each once", () => {
    expect(ACCESS_TABLE).toHaveLength(28);
    expect(new Set(AREA_IDS).size).toBe(AREA_IDS.length);
    for (const area of ["commission", "paymentSchedule", "takePayment", "cityPermitFacts", "cityOwnerNames", "cityMailingContractor", "cityRefresh", "permitRecord", "words"]) {
      expect(AREA_IDS, area).toContain(area);
    }
    // Carson's fifteenth and sixteenth rounds: commission is Owner/Admin full, Sales own, the General contractor and Project manager none.
    expect([areaCell("owner_admin", "commission"), areaCell("estimator", "commission"), areaCell("general_contractor", "commission"), areaCell("project_manager", "commission")]).toEqual(["do", "own", "none", "none"]);
    // Rounds 6 and 13: the schedule amounts, and taking money (Owner/Admin only).
    expect([areaCell("project_manager", "paymentSchedule"), areaCell("estimator", "paymentSchedule"), areaCell("general_contractor", "paymentSchedule")]).toEqual(["read", "own", "none"]);
    expect(MEMBER_ROLES.filter((r) => areaCell(r, "takePayment") !== "none")).toEqual(["owner_admin"]);
    // The City's records (round 23): owner names for the Owner, an Admin, the Project manager and Sales; mailing address and contractor name for the Owner and an Admin.
    expect(MEMBER_ROLES.filter((r) => areaCell(r, "cityOwnerNames") !== "none")).toEqual(["owner_admin", "project_manager", "estimator"]);
    expect(MEMBER_ROLES.filter((r) => areaCell(r, "cityMailingContractor") !== "none")).toEqual(["owner_admin"]);
    // The permit record (round 27): Owner/Admin and the General contractor write, the Project manager and Sales read.
    expect([areaCell("owner_admin", "permitRecord"), areaCell("general_contractor", "permitRecord"), areaCell("project_manager", "permitRecord"), areaCell("estimator", "permitRecord")]).toEqual(["do", "do", "read", "read"]);
  });

  it("words the Owner and an Admin apart", () => {
    expect(roleLabel("owner_admin", true)).toBe("Owner");
    expect(roleLabel("owner_admin", false)).toBe("Admin");
    expect(roleLabel("estimator", false)).toBe("Sales");
  });
});

describe("the access matrix: the server's defaults against the table, for every area that is built", () => {
  // Where the server is stricter than the table until a later task builds the view that leaves money out. A51 fails while one remains.
  const PENDING = [
    "estimator:pipeline", // the table says own; Sales read every open job (2026-11-16) and the server leaves the amounts of another's job out (A15, job-scope.ts)
    "estimator:paymentSchedule", // the table says own; Sales read the schedule's amounts through the role's extras and the job scope (A15)
    "estimator:index", // the table says own; Sales read the Index lists, and the lists leave out the jobs and amounts that are not theirs (A47, server/index-lists.ts, T2)
    "estimator:customers", // the table says own; Sales read the customers on jobs they sold or are accountable for, by the server's job scope (A45, server/customers.ts)
    "general_contractor:pricebook", // the table says do; permissions.md allows no role-wide Full on the Pricebook: he reads Read and holds the narrow right pricebook.price (A43)
  ];
  const roleAreas = (role: Role) => Object.entries(AREA_ACTIONS).map(([area, acts]) => ({ area, ...acts, cell: areaCell(role, area) }));

  it("matches the table cell by cell, except the listed pending cells", () => {
    const diffs: string[] = [];
    for (const role of SALES_PM_GC) {
      const a = actor(role);
      for (const { area, read, full, cell } of roleAreas(role)) {
        const want = cellLevel(role, cell);
        const readOk = read.every((x) => can(a, x));
        const fullOk = full.every((x) => can(a, x));
        const mismatch = (read.length > 0 && readOk !== (want !== "none")) || (full.length > 0 && fullOk !== (want === "full"));
        if (mismatch) diffs.push(`${role}:${area}`);
      }
    }
    expect(diffs.sort()).toEqual([...PENDING].sort());
  });

  it("reads Sales' own-job cells as a read of every open job (2026-11-16); the amounts follow the job scope, not the cell", () => {
    const own = Object.keys(AREA_ACTIONS).filter((a) => areaCell("estimator", a) === "own");
    expect(own).toEqual(["pipeline", "amounts", "paymentSchedule", "customers", "index"]); // the Index lists are job-scoped in server/index-lists.ts (A47); customers by the job scope (A45)
    expect(can(actor("estimator"), "index.read")).toBe(true);
    for (const a of AREA_ACTIONS.pipeline!.read) expect(can(actor("estimator"), a)).toBe(true);
    for (const a of AREA_ACTIONS.pipeline!.full) expect(can(actor("estimator"), a)).toBe(false);
    expect(can(actor("estimator"), "amounts.read")).toBe(false); // the quote routes read a job's own amounts through the scope
    expect(can(actor("estimator"), "job.balance")).toBe(true);
    expect(can(actor("crew"), "job.balance")).toBe(false);
  });

  it("lists every withheld action with the task that builds its view", () => {
    expect(WITHHELD.map((w) => `${w.role}:${w.action}:${w.until}`)).toEqual(["general_contractor:pricebook.manage:A43b", "estimator:property.manage:A41", "project_manager:property.manage:A41"]);
    for (const w of WITHHELD) {
      expect(roleDefaults(w.role).has(w.action)).toBe(false);
      expect(can(actor(w.role), w.action)).toBe(false);
    }
  });

  it("lists the areas not built yet, with their tasks, and no built area among them (A15b built commission: a fixed lock with its routes)", () => {
    const lockedWithRoute = new Set(FIXED_LOCKS.filter((l) => l.actions.length > 0 && !l.builtBy).flatMap((l) => l.areas));
    const notBuilt = AREA_IDS.filter((a) => !(a in AREA_ACTIONS) && !lockedWithRoute.has(a));
    expect(notBuilt).toEqual([
      "dashboard", "teamhub", "reports", "website", "companies",
      "takePayment", "words",
    ]);
  });

  it("gives the Project manager the table's rights and the readiness sign-off, and no money", () => {
    const pm = actor("project_manager");
    for (const a of ["estimate.approve", "estimate.prepare", "delivery.handover", "lead.create", "project.read", "project.manage", "amounts.read", "estimate.read", "agreement.read", "readiness.sign", "sitereview.record", "job.assign", "crew.assign", "canvass.record"] as Action[]) {
      expect(can(pm, a), a).toBe(true);
    }
    for (const a of ["payment.read", "payment.manage", "cost.read", "rates.read", "purchase.read", "permit.fee", "estimate.void", "changeorder.approve", "estimate.price_final", "agreement.manage", "material.manage", "schedule.manage", "member.manage", "permission.manage", "export.create", "company.configure", "job.close", "closeout.paperwork"] as Action[]) {
      expect(can(pm, a), a).toBe(false);
    }
    // The permit fee stays hidden from the Project manager with "Sees internal costs" on (W46); the costs open for him.
    expect(can(actor("project_manager", { internalCostGrant: true }), "permit.fee")).toBe(false);
    expect(can(actor("project_manager", { internalCostGrant: true }), "cost.read")).toBe(true);
  });

  it("gives the General contractor his work and no customer amount", () => {
    const gc = actor("general_contractor");
    for (const a of ["material.read", "material.manage", "purchase.read", "cost.record", "estimate.read", "agreement.read", "project.manage", "schedule.manage", "permit.record", "permit.read", "permit.fee", "sitereview.record", "closeout.read", "closeout.manage", "crew.assign", "crew.rate", "photo.read", "photo.upload", "readiness.read", "readiness.sign", "measurement.read", "canvass.read", "property.read"] as Action[]) {
      expect(can(gc, a), a).toBe(true);
    }
    for (const a of ["amounts.read", "payment.read", "payment.manage", "cost.read", "rates.read", "estimate.prepare", "estimate.approve", "estimate.void", "changeorder.approve", "agreement.manage", "closeout.paperwork", "job.close", "job.assign", "member.manage", "permission.manage", "crew.manage", "lead.create", "delivery.handover", "delivery.send", "history.confirm"] as Action[]) {
      expect(can(gc, a), a).toBe(false);
    }
  });

  it("gives every role but Crew its own notes and tasks (A21, the Tools area); Crew none, whatever is stored", () => {
    for (const role of ["owner_admin", "project_manager", "estimator", "general_contractor"] as Role[]) {
      for (const a of ["tools.notes", "tools.tasks"] as Action[]) {
        expect(can(actor(role), a), `${role} ${a}`).toBe(true);
        expect(roleDefaults(role).has(a), `${role} ${a} default`).toBe(true);
      }
    }
    for (const a of ["tools.notes", "tools.tasks"] as Action[]) {
      expect(can(actor("crew"), a), `crew ${a}`).toBe(false);
      expect(can(actor("crew", { stored: { roleChanges: { tools: "full" }, added: { tools: "full" } } }), a), `crew ${a} stored`).toBe(false);
      // The Owner can narrow a role's Tools to Read or None, which closes the writes.
      expect(can(actor("estimator", { stored: { roleChanges: { tools: "none" } } }), a), `sales ${a} none`).toBe(false);
    }
  });

  it("gives Sales leads and the hand-over of an approved version, never approval or money", () => {
    const sales = actor("estimator");
    expect(["lead.create", "delivery.handover", "estimate.prepare", "estimate.read"].every((a) => can(sales, a as Action))).toBe(true);
    for (const a of ["estimate.approve", "estimate.void", "payment.read", "payment.take", "material.manage", "amounts.read", "purchase.read", "permit.fee"] as Action[]) expect(can(sales, a), a).toBe(false);
    expect(can(actor("estimator", { internalCostGrant: true }), "permit.fee")).toBe(true);
  });
});

describe("the fixed locks", () => {
  it("name only real actions, and every lock's areas are outside the store's rules", () => {
    for (const lock of FIXED_LOCKS) {
      for (const a of lock.actions) expect(ACTIONS as readonly string[], a).toContain(a);
      for (const area of lock.areas) {
        expect(AREA_IDS, area).toContain(area);
        // A locked area takes no stored change, except the City's owner names, which the owner may narrow among the roles the lock allows.
        if (area !== "cityOwnerNames") expect(STORE_RULES[area], area).toBeUndefined();
      }
    }
    expect(LOCKED_ACTIONS.length).toBeGreaterThanOrEqual(13);
  });

  it("is not opened by any stored row, for any role, area, level or grant (every locked action)", () => {
    const everyArea = (level: Level) => Object.fromEntries(AREA_IDS.map((a) => [a, level]));
    const added = Object.fromEntries(AREA_IDS.map((a) => [a, "full" as const]));
    for (const { action, allowed } of LOCKED_ACTIONS) {
      for (const role of MEMBER_ROLES) {
        if (allowed.includes(role)) continue;
        for (const grants of [{}, { internalCostGrant: true, readinessGrant: true, historyConfirmGrant: true }]) {
          for (const level of LEVELS) {
            const a = actor(role, { ...grants, stored: { roleChanges: everyArea(level), added } });
            expect(can(a, action), `${role} ${action} ${level}`).toBe(false);
          }
        }
      }
      // And a stored row never takes it from the roles the lock names.
      for (const role of allowed) expect(can(actor(role, { stored: { roleChanges: everyArea("none") } }), action), `${role} ${action}`).toBe(true);
    }
  });

  it("keeps Payments, Customer amounts and Margin at Read, and the City's owner names from the General contractor and Crew", () => {
    for (const role of SALES_PM_GC) {
      for (const area of ["payments", "amounts", "margin"]) {
        expect(storeAllows(role, area, "read"), `${role} ${area}`).toBe(true);
        expect(storeAllows(role, area, "full"), `${role} ${area}`).toBe(false);
      }
    }
    for (const role of ["general_contractor", "crew", "owner_admin"] as Role[]) for (const level of LEVELS) expect(storeAllows(role, "cityOwnerNames", level)).toBe(false);
    for (const role of ["general_contractor", "crew"] as Role[]) {
      for (const area of ["cityOwnerNames", "cityMailingContractor", "cityRefresh"]) {
        for (const level of LEVELS) expect(effectiveLevel(role, area, { roleChanges: { [area]: level }, added: { [area]: "full" } }), `${role} ${area}`).toBe("none");
      }
    }
    // Commission: a stored row never opens it for the Project manager or the General contractor, even with Customer amounts added (rows W36, W54).
    const gc = { roleChanges: { commission: "full" as const }, added: { commission: "full" as const, amounts: "read" as const } };
    expect(effectiveLevel("general_contractor", "commission", gc)).toBe("none");
    expect(effectiveLevel("project_manager", "commission", gc)).toBe("none");
    expect(storeAllows("general_contractor", "commission", "read")).toBe(false);
  });

  it("gives Crew no stored change at all: no price through any row (FX02)", () => {
    const a = actor("crew", { stored: { roleChanges: Object.fromEntries(AREA_IDS.map((x) => [x, "full"])), added: Object.fromEntries(AREA_IDS.map((x) => [x, "full" as const])) } });
    expect(ACTIONS.filter((x) => can(a, x))).toEqual(["company.read", "evidence.append", "job.read", "photo.upload", "workorder.decide"]);
  });
});

describe("the order: locks, then the person's additions, then the role's stored change, then the default", () => {
  it("lets a stored change narrow and widen a role, and an added permission widen one person", () => {
    // Narrow: the Project manager's Quote set to Read takes away estimate.prepare but keeps estimate.read.
    const narrowed = actor("project_manager", { stored: { roleChanges: { quote: "read" } } });
    expect(can(narrowed, "estimate.prepare")).toBe(false);
    expect(can(narrowed, "estimate.read")).toBe(true);
    // The approval lock does not move with it.
    expect(can(narrowed, "estimate.approve")).toBe(true);
    // Widen: Sales' Cost set to Read opens purchase prices; a Full on Materials is past what the database lets Sales write, so it opens nothing
    // (review round 1, fix 3). Production to Read does not open the General contractor's writes.
    expect(can(actor("estimator", { stored: { roleChanges: { cost: "read" } } }), "purchase.read")).toBe(true);
    expect(can(actor("estimator", { stored: { roleChanges: { materials: "full" } } }), "material.manage")).toBe(false);
    expect(can(actor("general_contractor", { stored: { roleChanges: { production: "read" } } }), "schedule.manage")).toBe(false);
    // One person's addition: Customer amounts (Read) lets the General contractor read the quote; no more.
    const withAmounts = actor("general_contractor", { stored: { added: { amounts: "read", quote: "read" } } });
    expect(can(withAmounts, "estimate.read")).toBe(true);
    expect(can(withAmounts, "estimate.prepare")).toBe(false);
    expect(can(withAmounts, "payment.read")).toBe(false);
    expect(can(actor("general_contractor", { stored: { added: { payments: "read" } } }), "payment.read")).toBe(true);
    expect(can(actor("general_contractor", { stored: { added: { payments: "read" } } }), "payment.manage")).toBe(false);
    // A row the rules refuse is ignored, even if it reached the table.
    expect(can(actor("general_contractor", { stored: { added: { payments: "full" } } }), "payment.read")).toBe(false);
  });
});

// Review round 1, fix 3: the store never claims a right the database refuses. The guards behind each write action name these roles
// (migrations 009, 014, 024, 026, 029, 030, 032 as 037 rewrote them); the guards do not read the store.
const DB_WRITERS: Partial<Record<Action, readonly Role[]>> = {
  "material.manage": ["general_contractor"],
  "cost.record": ["general_contractor"],
  "schedule.manage": ["general_contractor"],
  "closeout.manage": ["general_contractor"],
  "permit.record": ["general_contractor"],
  "estimate.prepare": ["estimator", "project_manager"],
  "delivery.handover": ["estimator", "project_manager"],
  "canvass.record": ["estimator", "project_manager"],
  "inspection.record": ["estimator", "project_manager", "general_contractor"],
  "pricebook.manage": [],
  "pricebook.price": ["general_contractor"],
};

describe("the store never claims what the database refuses", () => {
  it("lets a stored Full or an added Full stand only where every write behind the area is one the role's database guards accept", () => {
    for (const role of SALES_PM_GC) {
      for (const area of AREA_IDS) {
        if (!storeAllows(role, area, "full")) continue;
        for (const action of AREA_ACTIONS[area]?.full ?? []) {
          const writers = DB_WRITERS[action];
          if (writers) expect(writers, `${role} ${area} ${action}`).toContain(role);
        }
      }
    }
    // Each reproduced case: stored Full is refused, and the right is not there.
    const cases: Array<[Role, string, Action]> = [
      ["estimator", "materials", "material.manage"], ["estimator", "cost", "cost.record"], ["estimator", "production", "schedule.manage"],
      ["general_contractor", "quote", "estimate.prepare"], ["project_manager", "permitRecord", "permit.record"], ["project_manager", "closeout", "closeout.manage"],
    ];
    for (const [role, area, action] of cases) {
      expect(storeAllows(role, area, "full"), `${role} ${area}`).toBe(false);
      expect(storeAllows(role, area, "read"), `${role} ${area}`).toBe(true);
      expect(storeMax(role, area), `${role} ${area}`).toBe("read");
      expect(can(actor(role, { stored: { roleChanges: { [area]: "full" }, added: { [area]: "full" } } }), action), `${role} ${area}`).toBe(false);
    }
  });

  it("opens a supplier-price write only for a person who sees supplier prices (plan 1.4c rule 3)", () => {
    for (const role of SALES_PM_GC) expect(storeMax(role, "pricebook"), role).toBe("read");
    // No role-wide Full, with or without the grant; one person's Full only with the grant, for Sales and the Project manager.
    for (const role of SALES_PM_GC) expect(storeAllows(role, "pricebook", "full", { internalCostGrant: true }) && role === "general_contractor", role).toBe(false);
    for (const role of ["estimator", "project_manager"] as Role[]) {
      const stored = (grant: boolean) => ({ stored: { added: { pricebook: "full" as const } }, internalCostGrant: grant });
      expect(can(actor(role, stored(false)), "pricebook.manage"), `${role} without the grant`).toBe(false);
      expect(can(actor(role, { ...stored(true) }), "pricebook.manage"), `${role} with the grant`).toBe(true);
      expect(can(actor(role, { ...stored(true) }), "cost.read"), `${role} sees prices with the grant`).toBe(true);
      expect(can(actor(role, { stored: { roleChanges: { pricebook: "full" } }, internalCostGrant: true }), "pricebook.manage"), `${role} role-wide`).toBe(false);
    }
    // A43 (review round 1): the General contractor changes a supplier price by the narrow right "pricebook.price", never a role-wide Full ("pricebook.manage" adds and changes products).
    expect(WITHHELD.find((x) => x.role === "general_contractor" && x.action === "pricebook.manage")).toBeDefined();
    expect(can(actor("general_contractor"), "pricebook.manage")).toBe(false);
    expect(can(actor("general_contractor"), "pricebook.price")).toBe(true);
    expect(roleDefaults("general_contractor").has("pricebook.manage")).toBe(false);
    expect(roleDefaults("general_contractor").has("pricebook.price")).toBe(true);
    expect(effectiveAccess(actor("general_contractor"), "pricebook")).toBe("read");
    expect(partialRights(actor("general_contractor"), "pricebook")).toEqual(["pricebook.price"]);
    // Even a stored role-wide Full cannot widen it.
    expect(can(actor("general_contractor", { stored: { roleChanges: { pricebook: "full" }, added: { pricebook: "full" } } }), "pricebook.manage")).toBe(false);
    // He still reads no customer amount and holds no cost.read: his prices come by purchase.read, and a customer rate never.
    expect(can(actor("general_contractor"), "amounts.read")).toBe(false);
    expect(can(actor("general_contractor"), "purchase.read")).toBe(true);
    // The other roles are as before: Sales and the Project manager only with the grant, Crew never.
    for (const role of ["estimator", "project_manager"] as Role[]) {
      expect(can(actor(role), "pricebook.manage"), role).toBe(false);
      expect(can(actor(role), "pricebook.price"), role).toBe(false);
    }
    expect(can(actor("crew"), "pricebook.manage")).toBe(false);
    expect(can(actor("crew"), "pricebook.price")).toBe(false);
  });
});

describe("the constants page after A14's dated note", () => {
  // Plan A14: the note goes in the header, not in the PRC-11 row, so no stamped value moves. These hashes are of the block, the version
  // and the row as they were on main before the task. A47 (2026-12-09) moved the block hash for one new line, IDX-1 (restore window,
  // 90 days, Carson 2026-11-17); see the dated note in constants.md. A50a (2026-12-10) moved it again for PHO-6 (the backup disk warning, 80 percent, plan G23; see the dated A50a note in constants.md). Owner 9 (2026-12-14) moved it again for LCK-1 to LCK-5 (the sign-in lockout schedule, Carson 2026-12-14, provisional; see the dated owner 9 note in constants.md).
  const md = readFileSync("docs/spec/constants.md", "utf8");
  const sha = (x: string) => createHash("sha256").update(x).digest("hex");
  it("leaves the machine-readable block, the constants version and the PRC-11 row byte for byte as they were", () => {
    const block = md.split("## Machine-readable values")[1]!.match(/```json\n([\s\S]*?)\n```/)![1]!;
    expect(sha(block)).toBe("9d26d06c872668703718a96010516466351b63a4e29b8b05c15d33ff53f553cd");
    expect(JSON.parse(block).version).toBe("0.6");
    expect(sha(md.split("\n").find((l) => l.startsWith("| PRC-11 |"))!)).toBe("5ec2a0c85dd3655ab62048c04a62ce99b5e9e6afe334b83e796ccfd19bebac26");
  });
  it("carries the dated note in the header, with its one added sentence", () => {
    const header = md.split("## Statuses")[0]!;
    expect(header).toContain("This note covers the sentences in this file that say a version needs Owner/Admin approval. Who types a final price is unchanged (PRC-11).");
    expect(header).toContain("owner, admin, or project manager");
  });
  it("notes the two sentences of c-asphalt.md and the invariant, and brings CLAUDE.md up to date", () => {
    const c = readFileSync("docs/spec/c-asphalt.md", "utf8");
    expect(c.match(/Dated note \(A14, 2026-11-30\)/g)).toHaveLength(2);
    expect(readFileSync("docs/spec/invariants.md", "utf8")).toContain("Dated note (A14, 2026-11-30");
    const claude = readFileSync("CLAUDE.md", "utf8");
    expect(claude).toContain("The Owner, an Admin or a Project manager approves every quote version");
    expect(claude).toContain("custom price");
  });
});

describe("A15: own jobs, assigned jobs and money by role (the pure rules)", () => {
  it("scopes a General contractor's Materials, Production and Closeout writes by how many hold the role (Carson, 2026-11-17, E14)", () => {
    expect(gcMayWriteJob({ generalContractors: 1, assignedToActor: false })).toBe(true);
    expect(gcMayWriteJob({ generalContractors: 0, assignedToActor: false })).toBe(true);
    expect(gcMayWriteJob({ generalContractors: 2, assignedToActor: false })).toBe(false);
    expect(gcMayWriteJob({ generalContractors: 2, assignedToActor: true })).toBe(true);
    expect(gcMayWriteJob({ generalContractors: 5, assignedToActor: true })).toBe(true);
    expect(JOB_NOT_ASSIGNED).toBe("This job is not assigned to you.");
  });

  it("ties photos and the readiness sign-off to the assignment, whatever the count", () => {
    expect(gcMayWriteAssigned({ assignedToActor: true })).toBe(true);
    expect(gcMayWriteAssigned({ assignedToActor: false })).toBe(false);
  });

  it("lets only the Owner, an Admin and a Project manager assign a job", () => {
    expect(MEMBER_ROLES.filter(mayAssignJob)).toEqual(["owner_admin", "project_manager"]);
    // The same list as the fixed lock on the action.
    expect(FIXED_LOCKS.find((l) => l.actions.includes("job.assign"))!.allowed).toEqual(MEMBER_ROLES.filter(mayAssignJob));
  });

  it("calls a job Sales' own when they sold it or are accountable for it; the Owner, Admins and the Project manager reach every job", () => {
    const job = { soldBy: "eli", accountableUserId: "carson" };
    expect(isOwnJob("estimator", "eli", job)).toBe(true);
    expect(isOwnJob("estimator", "carson", job)).toBe(true);
    expect(isOwnJob("estimator", "gabe", job)).toBe(false);
    expect(isOwnJob("estimator", "gabe", { soldBy: null, accountableUserId: null })).toBe(false);
    expect(isOwnJob("project_manager", "allen", job)).toBe(true);
    expect(isOwnJob("owner_admin", "carson", job)).toBe(true);
    expect(isOwnJob("general_contractor", "jaran", job)).toBe(false);
    expect(isOwnJob("crew", "c", job)).toBe(false);
  });

  it("gives a customer amount to the Owner, the Project manager, Sales on their own job, and the General contractor only with the permission", () => {
    expect(mayReadJobAmounts("owner_admin", false, false)).toBe(true);
    expect(mayReadJobAmounts("project_manager", false, true)).toBe(true);
    expect(mayReadJobAmounts("project_manager", false, false)).toBe(false); // a stored "none" for Customer amounts takes it from the Project manager
    expect(mayReadJobAmounts("estimator", true, false, true)).toBe(false); // and from Sales on their own job
    expect(mayReadJobAmounts("estimator", true, true, true)).toBe(true); // unless the Owner added it for the person
    expect(mayReadJobAmounts("estimator", true, false)).toBe(true);
    expect(mayReadJobAmounts("estimator", false, false)).toBe(false);
    expect(mayReadJobAmounts("general_contractor", true, false)).toBe(false);
    expect(mayReadJobAmounts("general_contractor", true, true)).toBe(true);
    expect(mayReadJobAmounts("crew", true, true)).toBe(false);
  });

  it("gives the payment schedule's amounts to Sales on their own jobs and the Project manager on every job, and the ledger to the Owner and Admins alone", () => {
    expect(mayReadScheduleAmounts("estimator", true)).toBe(true);
    expect(mayReadScheduleAmounts("estimator", false)).toBe(false);
    expect(mayReadScheduleAmounts("project_manager", false)).toBe(true);
    expect(mayReadScheduleAmounts("general_contractor", true, false)).toBe(false);
    expect(mayReadScheduleAmounts("project_manager", false, false)).toBe(false); // a stored change that removes it applies
    expect(mayReadScheduleAmounts("crew", true)).toBe(false);
    expect(MEMBER_ROLES.filter(mayReadPaymentMoney)).toEqual(["owner_admin"]);
  });

  it("words the balance as the design draws it: Paid, Outstanding or Unknown for Sales; Paid, Not paid or Unknown for the General contractor", () => {
    expect((["paid", "outstanding", "unknown"] as const).map((s) => balanceWord("estimator", s))).toEqual(["Paid", "Outstanding", "Unknown"]);
    expect((["paid", "outstanding", "unknown"] as const).map((s) => balanceWord("general_contractor", s))).toEqual(["Paid", "Not paid", "Unknown"]);
    expect(balanceWord("project_manager", "outstanding")).toBe("Outstanding");
  });
});

// A29 (2026-12-10): the New menu's "Log a contact" asks the server (GET /api/me/access `may.logCall`, which is mayManageJobs), never a role name.
describe("may log a call (mayManageJobs: the New menu's Log a contact)", () => {
  it("is the Owner or an Admin, the Project manager, and Sales or any other role the stored Pipeline gives Full; plain Sales and the General contractor never", () => {
    expect(mayManageJobs(actor("owner_admin"))).toBe(true);
    expect(mayManageJobs(actor("project_manager"))).toBe(true);
    expect(mayManageJobs(actor("estimator"))).toBe(false);
    expect(mayManageJobs(actor("estimator", { stored: { roleChanges: { pipeline: "full" }, added: {} } }))).toBe(true);
    expect(mayManageJobs(actor("general_contractor"))).toBe(false);
    expect(mayManageJobs(actor("general_contractor", { stored: { roleChanges: { pipeline: "full" }, added: {} } }))).toBe(false);
    expect(mayManageJobs(actor("crew"))).toBe(false);
  });
});
