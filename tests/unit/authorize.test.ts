import { describe, expect, it } from "vitest";

import { ACTIONS, type Action, type Actor, authorize, can, HttpError } from "../../server/authorize";

// The starting matrix (permissions.md). Every Crew cell that must be denied is listed, so a change to the
// matrix that grants one fails here before any route test runs.
const actor = (role: Actor["role"], grants: Partial<Pick<Actor, "readinessGrant" | "internalCostGrant" | "historyConfirmGrant">> = {}): Actor => ({
  userId: "u",
  companyId: "c",
  membershipId: "m",
  role,
  readinessGrant: false,
  internalCostGrant: false,
  historyConfirmGrant: false,
  ...grants,
});

const CREW_DENIED: Action[] = [
  ...(["crew.manage", "schedule.manage", "readiness.read", "readiness.sign", "permit.read", "permit.record", "material.read", "material.manage", "closeout.read", "closeout.manage"] as Action[]),
  "company.configure",
  "member.read",
  "member.manage",
  "rates.read",
  "audit.read",
  "source.read",
  "source.manage",
  "evidence.read",
  "project.read",
  "project.manage",
  "export.create",
  "property.read",
  "property.manage",
  "history.confirm",
  "crew.assign",
  "photo.read",
  "backup.read",
  // T11: no measurements, estimates, internal costs or pricebook for Crew (FX02)
  "measurement.read",
  "measurement.write",
  "estimate.read",
  "cost.read",
  "pricebook.read",
  "pricebook.manage",
  "pricebook.price",
  // T12: no quote versions, typed prices, approvals or acceptances for Crew (FX02)
  "estimate.prepare",
  "estimate.price_final",
  "estimate.approve",
  "estimate.accept",
  // T13: no agreements, clocks, deliveries or customer links for Crew (FX02)
  "agreement.read",
  "agreement.manage",
  "delivery.send",
  // T14: no payment ledger, schedule, payment documents or work days for Crew (FX02)
  "payment.read",
  "payment.manage",
];

/** A10's actions, at the very end of ACTIONS (after MX4's): crew records, the schedule, readiness facts, work-order decisions and the permit. */
const A10_ACTIONS: Action[] = ["crew.manage", "schedule.manage", "readiness.read", "readiness.sign", "workorder.decide", "permit.read", "permit.record"];

/** A11's actions, at the very end of ACTIONS (after A10's): material orders and their pick lists. */
const A11_ACTIONS: Action[] = ["material.read", "material.manage"];

/** The actions before A10's, for the older position checks. */
/** A12a's two actions, at the very end of ACTIONS. */
const A12A_ACTIONS: Action[] = ["closeout.read", "closeout.manage"];
/** A14's fifteen actions, at the very end of ACTIONS (plan 1.4a, 1.4b). */
const A14_ACTIONS: Action[] = [
  "lead.create", "delivery.handover", "estimate.void", "changeorder.approve", "amounts.read", "purchase.read", "cost.record", "permit.fee",
  "sitereview.record", "crew.rate", "closeout.paperwork", "job.close", "job.assign", "payment.take", "permission.manage",
];
/** A15's action, after A14's (the balance word of a job). */
const A15_ACTIONS: Action[] = ["job.balance", "schedule.read"];
/** A15b's two actions, at the very end of ACTIONS: both behind fixed locks (the Owner or an Admin; Sales read their own lines). */
const A15B_ACTIONS: Action[] = ["commission.read", "commission.manage"];
/** A15c's four actions, after A15's (the City's records). */
const A15C_ACTIONS: Action[] = ["city.read", "city.owner", "city.private", "city.refresh"];
/** A45's three actions, after A15c's: customer.read (not Crew; Sales on their own jobs), customer.manage (Owner/Admin only) and customer.stop. */
const A45_ACTIONS: Action[] = ["customer.read", "customer.manage", "customer.stop"];
/** A21's two actions, after A45's and before A47's: the member's own notes and tasks (every role but Crew). */
const A21_ACTIONS: Action[] = ["tools.notes", "tools.tasks"];
/** A22's five actions, after A21's and before A47's: the Calendar and its bookings. */
const A22_ACTIONS: Action[] = ["calendar.read", "calendar.write", "calendar.office", "booking.decide", "booking.settings"];
/** A23's two actions, after A22's and before A47's: the Activity and Website tabs (the Tools area's read). */
const A23_ACTIONS: Action[] = ["activity.read", "website.read"];
/** A47's three actions, at the very end of ACTIONS: the Index read, its CSV export and the delete rights. */
const A47_ACTIONS: Action[] = ["index.read", "index.export", "index.manage"];
/** A30's three actions, at the very end of ACTIONS (2026-12-10): checklist answers and findings, order waste, a hidden condition. */
const A30_ACTIONS: Action[] = ["inspection.record", "waste.set", "hidden.report"];
/** The Roof Layer Studio intake's one action, at the very end of ACTIONS (2026-12-10): Owner/Admin only. */
const STUDIO_ACTIONS: Action[] = ["studio.import"];
const A36B_ACTIONS: Action[] = ["change.request"];
const BEFORE_A14 = () => ACTIONS.slice(0, ACTIONS.length - A36B_ACTIONS.length - STUDIO_ACTIONS.length - A30_ACTIONS.length - A14_ACTIONS.length - A15_ACTIONS.length - A15B_ACTIONS.length - A15C_ACTIONS.length - A45_ACTIONS.length - A21_ACTIONS.length - A22_ACTIONS.length - A23_ACTIONS.length - A47_ACTIONS.length);
const BEFORE_A10 = () => BEFORE_A14().slice(0, BEFORE_A14().length - A10_ACTIONS.length - A11_ACTIONS.length - A12A_ACTIONS.length);

/** MX3's action, right before MX4's (2026-11-08): the shared NOAA storm data. */
const MX3_ACTIONS: Action[] = ["storm.read"];

/** MX4's actions, at the end of ACTIONS (2026-11-08): canvassing. */
const MX4_ACTIONS: Action[] = ["canvass.read", "canvass.record", "canvass.manage"];

/** T14's actions, right before MX3's. */
const T14_ACTIONS: Action[] = ["payment.read", "payment.manage"];

/** T13's actions, right before T14's. */
const T13_ACTIONS: Action[] = ["agreement.read", "agreement.manage", "delivery.send"];

/** T12's quote-version actions, in ACTIONS order right after estimate.read. */
const T12_ACTIONS: Action[] = ["estimate.prepare", "estimate.price_final", "estimate.approve", "estimate.accept"];

/** The Estimator's cells (permissions.md, Dec. 10, Dec. 15; T11 plan D8; T12): measurements, drafts and preparing versions, no approval. */
const ESTIMATOR_ALLOWED: Action[] = [
  "company.read",
  "source.read",
  "evidence.read",
  "evidence.append",
  "project.read", // A15: Sales read every open job, without amounts on a job they did not sell
  "job.balance", // A15: the balance word of a job; the amounts of a job they did not sell are left out by the server
  "schedule.read", // A15: the payment schedule's amounts, on their own jobs (the job scope)
  "index.read", // A47: the Index lists, job-scoped
  "commission.read", // A15b: Sales read their own commission lines (a fixed lock; the Project manager and the General contractor never)
  "city.read", // A15c: the City permit facts
  "city.owner", // A15c: owner names on record
  "customer.read", // A45: customers on their own jobs (server/customers.ts scopes the rows)
  "customer.stop", // A45: Sales record a stop on a customer of their own jobs (it only restricts contact)
  "tools.notes", // A21: the member's own notes
  "tools.tasks", // A21: the member's own tasks and lists
  "calendar.read", // A22: the Calendar feed and the booking list
  "activity.read", // A23: the Activity feed
  "website.read", // A23: the Website tab
  "calendar.write", // A22: Calendar events
  "calendar.office", // A22: inspection and office events
  "booking.decide", // A22: accept, decline, reschedule and match a booking request
  "property.read",
  "measurement.read",
  "measurement.write",
  "inspection.record", // A30: Sales record checklist answers and findings (Measure's Full)
  "estimate.read",
  "estimate.prepare",
  "pricebook.read",
  "agreement.read",
  "storm.read",
  "canvass.read",
  "canvass.record",
  "permit.read",
  // A14: Sales read Materials and Closeout as the design's table says (no prices, no amounts beyond their own), create leads and hand over an approved quote or agreement.
  "material.read",
  "closeout.read",
  "lead.create",
  "delivery.handover",
];

describe("authorize(): A30's inspection actions", () => {
  it("inspection.record: the Owner or an Admin, Sales and the Project manager; waste.set and hidden.report: the Owner or an Admin and the General contractor; Crew none, whatever is stored or granted", () => {
    const roles = ["owner_admin", "project_manager", "estimator", "general_contractor", "crew"] as const;
    expect(ACTIONS.slice(-5, -2)).toEqual(A30_ACTIONS);
    expect(roles.filter((r) => can(actor(r), "inspection.record"))).toEqual(["owner_admin", "project_manager", "estimator"]);
    expect(roles.filter((r) => can(actor(r), "waste.set"))).toEqual(["owner_admin", "general_contractor"]);
    expect(roles.filter((r) => can(actor(r), "hidden.report"))).toEqual(["owner_admin", "general_contractor"]);
    const crew: Actor = { ...actor("crew", { internalCostGrant: true, readinessGrant: true, historyConfirmGrant: true }), stored: { roleChanges: { measure: "full", materials: "full" }, added: { measure: "full", materials: "full" } } };
    for (const a of A30_ACTIONS) expect(can(crew, a), a).toBe(false);
    // A stored Full on Materials opens no waste for Sales or the Project manager: the database lets only the Owner/Admin and the General contractor write it.
    for (const r of ["estimator", "project_manager"] as const) {
      expect(can({ ...actor(r), stored: { roleChanges: { materials: "full" }, added: { materials: "full" } } }, "waste.set"), r).toBe(false);
    }
    // His default stops at Read on Measure (the table's cell): he reads, and changes no finding.
    expect(can(actor("general_contractor"), "inspection.record")).toBe(false);
  });
});

describe("authorize(): A22's Calendar actions", () => {
  it("calendar.read and calendar.write: every role but Crew; calendar.office and booking.decide: Owner/Admin, the Project manager and Sales; booking.settings: the Owner or an Admin only, whatever is stored or granted", () => {
    const roles = ["owner_admin", "project_manager", "estimator", "general_contractor", "crew"] as const;
    expect(roles.filter((r) => can(actor(r), "calendar.read"))).toEqual(["owner_admin", "project_manager", "estimator", "general_contractor"]);
    expect(roles.filter((r) => can(actor(r), "calendar.write"))).toEqual(["owner_admin", "project_manager", "estimator", "general_contractor"]);
    expect(roles.filter((r) => can(actor(r), "calendar.office"))).toEqual(["owner_admin", "project_manager", "estimator"]);
    expect(roles.filter((r) => can(actor(r), "booking.decide"))).toEqual(["owner_admin", "project_manager", "estimator"]);
    expect(roles.filter((r) => can(actor(r), "booking.settings"))).toEqual(["owner_admin"]);
    for (const r of ["project_manager", "estimator", "general_contractor", "crew"] as const) {
      const granted: Actor = { ...actor(r, { internalCostGrant: true, readinessGrant: true, historyConfirmGrant: true }), stored: { roleChanges: { tools: "full" }, added: { tools: "full" } } };
      expect(can(granted, "booking.settings"), r).toBe(false);
    }
    // The General contractor never gets the office extras from the Tools area, and Crew gets nothing from a stored row.
    const gcFull: Actor = { ...actor("general_contractor"), stored: { added: { tools: "full" } } };
    expect([can(gcFull, "calendar.office"), can(gcFull, "booking.decide")]).toEqual([false, false]);
    const crewAdded: Actor = { ...actor("crew"), stored: { added: { tools: "full" } } };
    expect([can(crewAdded, "calendar.read"), can(crewAdded, "calendar.write")]).toEqual([false, false]);
    // A stored Read closes the write, and None closes the read too.
    const read: Actor = { ...actor("estimator"), stored: { roleChanges: { tools: "read" } } };
    expect([can(read, "calendar.read"), can(read, "calendar.write")]).toEqual([true, false]);
    const none: Actor = { ...actor("estimator"), stored: { roleChanges: { tools: "none" } } };
    expect(can(none, "calendar.read")).toBe(false);
  });
});

describe("authorize(): the Roof Layer Studio intake action", () => {
  it("studio.import: the Owner or an Admin only, whatever is stored or granted", () => {
    expect(ACTIONS.slice(-2, -1)).toEqual(STUDIO_ACTIONS);
    const roles = ["owner_admin", "project_manager", "estimator", "general_contractor", "crew"] as const;
    expect(roles.filter((r) => can(actor(r), "studio.import"))).toEqual(["owner_admin"]);
    for (const r of ["project_manager", "estimator", "general_contractor", "crew"] as const) {
      const granted: Actor = { ...actor(r, { internalCostGrant: true, readinessGrant: true, historyConfirmGrant: true }), stored: { roleChanges: { measure: "full" }, added: { measure: "full" } } };
      expect(can(granted, "studio.import"), r).toBe(false);
    }
  });
});

describe("authorize(): the sign-in locks action (owner 9)", () => {
  it("signin.locks: the Owner or an Admin only, whatever is stored or granted", () => {
    const roles = ["owner_admin", "project_manager", "estimator", "general_contractor", "crew"] as const;
    expect(roles.filter((r) => can(actor(r), "signin.locks"))).toEqual(["owner_admin"]);
    for (const r of ["project_manager", "estimator", "general_contractor", "crew"] as const) {
      const granted: Actor = { ...actor(r, { internalCostGrant: true, readinessGrant: true, historyConfirmGrant: true }), stored: { roleChanges: { tools: "full" }, added: { tools: "full" } } };
      expect(can(granted, "signin.locks"), r).toBe(false);
    }
  });
});

describe("authorize(): A23's Activity and Website actions", () => {
  it("activity.read and website.read: every role but Crew, from the Tools area's read; Crew gets neither from a stored row; None closes both", () => {
    expect(ACTIONS.slice(-10, -8)).toEqual(A23_ACTIONS);
    const roles = ["owner_admin", "project_manager", "estimator", "general_contractor", "crew"] as const;
    for (const a of A23_ACTIONS) expect(roles.filter((r) => can(actor(r), a)), a).toEqual(["owner_admin", "project_manager", "estimator", "general_contractor"]);
    const crewAdded: Actor = { ...actor("crew"), stored: { added: { tools: "full" } } };
    for (const a of A23_ACTIONS) expect(can(crewAdded, a)).toBe(false);
    const none: Actor = { ...actor("estimator"), stored: { roleChanges: { tools: "none" } } };
    for (const a of A23_ACTIONS) expect(can(none, a)).toBe(false);
    // Who sees what inside the answers rests on these existing actions (probed 2026-12-10).
    expect(roles.filter((r) => can(actor(r), "payment.read"))).toEqual(["owner_admin"]);
    expect(roles.filter((r) => can(actor(r), "audit.read"))).toEqual(["owner_admin"]);
  });
});

describe("authorize(): A47's Index actions", () => {
  it("index.read: every role but Crew; index.export and index.manage: the Owner or an Admin only, whatever is stored or granted", () => {
    expect(ACTIONS.slice(-8, -5)).toEqual(A47_ACTIONS);
    const roles = ["owner_admin", "project_manager", "estimator", "general_contractor", "crew"] as const;
    expect(roles.filter((r) => can(actor(r), "index.read"))).toEqual(["owner_admin", "project_manager", "estimator", "general_contractor"]);
    expect(roles.filter((r) => can(actor(r), "index.export"))).toEqual(["owner_admin"]);
    expect(roles.filter((r) => can(actor(r), "index.manage"))).toEqual(["owner_admin"]);
    for (const r of ["project_manager", "estimator", "general_contractor", "crew"] as const) {
      const granted: Actor = { ...actor(r, { internalCostGrant: true, readinessGrant: true, historyConfirmGrant: true }), stored: { roleChanges: { index: "full" }, added: { index: "full" } } };
      expect(can(granted, "index.export"), r).toBe(false);
      expect(can(granted, "index.manage"), r).toBe(false);
    }
    const removed: Actor = { ...actor("general_contractor"), stored: { roleChanges: { index: "none" } } };
    expect(can(removed, "index.read")).toBe(false);
    const crewAdded: Actor = { ...actor("crew"), stored: { added: { index: "read" } } };
    expect(can(crewAdded, "index.read")).toBe(false);
  });
});

describe("authorize(): A45's customer actions", () => {
  it("customer.read: every role but Crew (the General contractor read only); customer.stop: the Owner or an Admin, the Project manager and Sales; customer.manage: the Owner or an Admin only, whatever is stored or granted", () => {
    const roles = ["owner_admin", "project_manager", "estimator", "general_contractor", "crew"] as const;
    expect(ACTIONS.slice(-20, -10)).toEqual([...A45_ACTIONS, ...A21_ACTIONS, ...A22_ACTIONS]);
    expect(roles.filter((r) => can(actor(r), "customer.read"))).toEqual(["owner_admin", "project_manager", "estimator", "general_contractor"]);
    expect(roles.filter((r) => can(actor(r), "customer.stop"))).toEqual(["owner_admin", "project_manager", "estimator"]);
    expect(roles.filter((r) => can(actor(r), "customer.manage"))).toEqual(["owner_admin"]);
    for (const r of ["project_manager", "estimator", "general_contractor"] as const) {
      const granted: Actor = { ...actor(r, { internalCostGrant: true, readinessGrant: true, historyConfirmGrant: true }), stored: { roleChanges: { customers: "full" }, added: { customers: "full" } } };
      expect(can(granted, "customer.manage"), r).toBe(false);
    }
    // The General contractor cannot be given the stop by anything stored or granted.
    const gcGranted: Actor = { ...actor("general_contractor", { internalCostGrant: true, readinessGrant: true, historyConfirmGrant: true }), stored: { roleChanges: { customers: "full" }, added: { customers: "full" } } };
    expect(can(gcGranted, "customer.stop")).toBe(false);
    const removed: Actor = { ...actor("general_contractor"), stored: { roleChanges: { customers: "none" } } };
    expect(can(removed, "customer.read")).toBe(false);
  });
});

describe("authorize(): A15b's commission actions", () => {
  it("commission.read: the Owner or an Admin and Sales only; commission.manage: the Owner or an Admin only; no grant or stored change opens either for the Project manager, the General contractor or Crew", () => {
    const roles = ["owner_admin", "estimator", "project_manager", "general_contractor", "crew"] as const;
    expect(roles.filter((r) => can(actor(r), "commission.read"))).toEqual(["owner_admin", "estimator"]);
    expect(roles.filter((r) => can(actor(r), "commission.manage"))).toEqual(["owner_admin"]);
    for (const r of ["project_manager", "general_contractor"] as const) {
      const granted: Actor = { ...actor(r, { internalCostGrant: true, readinessGrant: true, historyConfirmGrant: true }), stored: { roleChanges: { commission: "full", margin: "full", amounts: "read" }, added: { commission: "full", margin: "read", amounts: "read" } } };
      expect(can(granted, "commission.read"), r).toBe(false);
      expect(can(granted, "commission.manage"), r).toBe(false);
    }
  });
});

describe("authorize()", () => {
  it("gives Owner/Admin every action", () => {
    for (const a of ACTIONS) expect(can(actor("owner_admin"), a), a).toBe(true);
  });

  it("denies Crew prices, money, members, audit, sources and other people's photos", () => {
    for (const a of CREW_DENIED) expect(can(actor("crew"), a), a).toBe(false);
    expect(ACTIONS.filter((a) => can(actor("crew"), a))).toEqual(["company.read", "evidence.append", "job.read", "photo.upload", "workorder.decide"]);
  });

  it("gives the Estimator exactly measurements, drafts and the pricebook's states, with no approval or internal cost", () => {
    expect(ACTIONS.filter((a) => can(actor("estimator"), a))).toEqual(ACTIONS.filter((a) => ESTIMATOR_ALLOWED.includes(a)));
    for (const a of ["rates.read", "cost.read", "member.manage", "pricebook.manage", "project.manage", "property.manage", "history.confirm", "export.create", "crew.assign"] as const) {
      expect(can(actor("estimator"), a), a).toBe(false);
    }
  });

  it("places T12's actions right after estimate.read, gives the Estimator only estimate.prepare, and Owner/Admin all four", () => {
    const at = ACTIONS.indexOf("estimate.read");
    expect(ACTIONS.slice(at + 1, at + 5)).toEqual(T12_ACTIONS);
    expect(T12_ACTIONS.filter((a) => can(actor("estimator"), a))).toEqual(["estimate.prepare"]);
    expect(T12_ACTIONS.filter((a) => can(actor("owner_admin"), a))).toEqual(T12_ACTIONS);
    // No grant opens a typed price, an approval or an acceptance (Dec. 15).
    const granted = actor("estimator", { internalCostGrant: true, historyConfirmGrant: true, readinessGrant: true });
    expect(T12_ACTIONS.filter((a) => can(granted, a))).toEqual(["estimate.prepare"]);
  });

  it("places T13's actions at the end; the Estimator reads agreements only, Crew gets none, and no grant adds one", () => {
    expect(BEFORE_A10().slice(-9, -6)).toEqual(T13_ACTIONS);
    expect(T13_ACTIONS.filter((a) => can(actor("owner_admin"), a))).toEqual(T13_ACTIONS);
    expect(T13_ACTIONS.filter((a) => can(actor("estimator"), a))).toEqual(["agreement.read"]);
    expect(T13_ACTIONS.filter((a) => can(actor("crew"), a))).toEqual([]);
    const granted = actor("estimator", { internalCostGrant: true, historyConfirmGrant: true, readinessGrant: true });
    expect(T13_ACTIONS.filter((a) => can(granted, a))).toEqual(["agreement.read"]);
  });

  it("places T14's actions at the end; Owner/Admin has both, an Estimator and Crew none, and no grant adds one", () => {
    expect(BEFORE_A10().slice(-6, -4)).toEqual(T14_ACTIONS);
    expect(T14_ACTIONS.filter((a) => can(actor("owner_admin"), a))).toEqual(T14_ACTIONS);
    expect(T14_ACTIONS.filter((a) => can(actor("estimator"), a))).toEqual([]);
    expect(T14_ACTIONS.filter((a) => can(actor("crew"), a))).toEqual([]);
    const granted = actor("estimator", { internalCostGrant: true, historyConfirmGrant: true, readinessGrant: true });
    expect(T14_ACTIONS.filter((a) => can(granted, a))).toEqual([]);
  });

  it("places MX4's actions at the end; the Estimator reads and records canvassing, only Owner/Admin manages it, Crew never", () => {
    expect(BEFORE_A10().slice(-3)).toEqual(MX4_ACTIONS);
    expect(MX4_ACTIONS.filter((a) => can(actor("owner_admin"), a))).toEqual(MX4_ACTIONS);
    expect(MX4_ACTIONS.filter((a) => can(actor("estimator"), a))).toEqual(["canvass.read", "canvass.record"]);
    expect(MX4_ACTIONS.filter((a) => can(actor("crew"), a))).toEqual([]);
    const granted = actor("estimator", { internalCostGrant: true, historyConfirmGrant: true, readinessGrant: true });
    expect(MX4_ACTIONS.filter((a) => can(granted, a))).toEqual(["canvass.read", "canvass.record"]);
  });

  it("places MX3's storm.read right before MX4's; Owner/Admin and the Estimator have it, Crew never, and no grant gives it to Crew", () => {
    expect(BEFORE_A10().slice(-4, -3)).toEqual(MX3_ACTIONS);
    expect(MX3_ACTIONS.filter((a) => can(actor("owner_admin"), a))).toEqual(MX3_ACTIONS);
    expect(MX3_ACTIONS.filter((a) => can(actor("estimator"), a))).toEqual(MX3_ACTIONS);
    expect(MX3_ACTIONS.filter((a) => can(actor("crew"), a))).toEqual([]);
    const crewGranted = actor("crew", { internalCostGrant: true, historyConfirmGrant: true, readinessGrant: true });
    expect(MX3_ACTIONS.filter((a) => can(crewGranted, a))).toEqual([]);
  });

  it("lets an Estimator's grants add internal costs and roof-history confirmation, and nothing else", () => {
    const costs = actor("estimator", { internalCostGrant: true });
    expect(ACTIONS.filter((a) => can(costs, a) && !ESTIMATOR_ALLOWED.includes(a))).toEqual(["rates.read", "cost.read", "purchase.read", "permit.fee"]);
    const history = actor("estimator", { historyConfirmGrant: true });
    expect(ACTIONS.filter((a) => can(history, a) && !ESTIMATOR_ALLOWED.includes(a))).toEqual(["history.confirm"]);
    // The readiness grant is Stage C's authorized PM; it opens no T11 action, only A10's readiness facts and site reviews.
    expect(ACTIONS.filter((a) => can(actor("estimator", { readinessGrant: true }), a) && !ESTIMATOR_ALLOWED.includes(a))).toEqual(["readiness.read", "readiness.sign", "sitereview.record"]);
  });

  it("places A10's seven actions at the end; Owner/Admin has all, Crew only workorder.decide, an Estimator only the permit read", () => {
    expect(BEFORE_A14().slice(-11, -4)).toEqual(A10_ACTIONS);
    expect(A10_ACTIONS.filter((a) => can(actor("owner_admin"), a))).toEqual(A10_ACTIONS);
    expect(A10_ACTIONS.filter((a) => can(actor("crew"), a))).toEqual(["workorder.decide"]);
    expect(A10_ACTIONS.filter((a) => can(actor("estimator"), a))).toEqual(["permit.read"]);
    // The Project manager and Sales read the permit record and are refused every write, with any grant (1.4g).
    const granted = actor("estimator", { internalCostGrant: true, historyConfirmGrant: true, readinessGrant: true });
    expect(can(granted, "permit.read")).toBe(true);
    expect(can(granted, "permit.record")).toBe(false);
    expect(A10_ACTIONS.filter((a) => can(granted, a))).toEqual(["readiness.read", "readiness.sign", "permit.read"]);
    const crewGranted = actor("crew", { internalCostGrant: true, historyConfirmGrant: true, readinessGrant: true });
    expect(A10_ACTIONS.filter((a) => can(crewGranted, a))).toEqual(["workorder.decide"]);
  });

  it("places A11's two actions last; Owner/Admin has both, the internal-cost grant adds the read only, Crew and the readiness grant get none", () => {
    expect(BEFORE_A14().slice(-4, -2)).toEqual(A11_ACTIONS);
    expect(A11_ACTIONS.filter((a) => can(actor("owner_admin"), a))).toEqual(A11_ACTIONS);
    // Sales read Materials without prices (the design's table); the grant adds the prices, never a write.
    expect(A11_ACTIONS.filter((a) => can(actor("estimator"), a))).toEqual(["material.read"]);
    expect(A11_ACTIONS.filter((a) => can(actor("estimator", { internalCostGrant: true }), a))).toEqual(["material.read"]);
    expect(A11_ACTIONS.filter((a) => can(actor("estimator", { readinessGrant: true }), a))).toEqual(["material.read"]);
    expect(A11_ACTIONS.filter((a) => can(actor("crew", { internalCostGrant: true, readinessGrant: true, historyConfirmGrant: true }), a))).toEqual([]);
  });

  it("places A12a's two actions last; Owner/Admin has both, an Estimator with any grant and Crew get none", () => {
    expect(BEFORE_A14().slice(-2)).toEqual(A12A_ACTIONS);
    expect(A12A_ACTIONS.filter((a) => can(actor("owner_admin"), a))).toEqual(A12A_ACTIONS);
    // Sales read the closeout page (the design's table: "Read; follow-up call and review request draft"), never write it.
    expect(A12A_ACTIONS.filter((a) => can(actor("estimator"), a))).toEqual(["closeout.read"]);
    const granted = { internalCostGrant: true, readinessGrant: true, historyConfirmGrant: true };
    expect(A12A_ACTIONS.filter((a) => can(actor("estimator", granted), a))).toEqual(["closeout.read"]);
    expect(A12A_ACTIONS.filter((a) => can(actor("crew", granted), a))).toEqual([]);
  });

  it("never lets a grant widen Crew", () => {
    const granted = actor("crew", { internalCostGrant: true, historyConfirmGrant: true, readinessGrant: true });
    expect(ACTIONS.filter((a) => can(granted, a))).toEqual(["company.read", "evidence.append", "job.read", "photo.upload", "workorder.decide"]);
    for (const a of CREW_DENIED) expect(can(granted, a), a).toBe(false);
  });

  it("answers 401 without an actor and 403 for a denied action", () => {
    expect(() => authorize(null, "company.read")).toThrow(HttpError);
    try {
      authorize(null, "company.read");
    } catch (e) {
      expect((e as HttpError).status).toBe(401);
    }
    try {
      authorize(actor("crew"), "rates.read");
    } catch (e) {
      expect((e as HttpError).status).toBe(403);
    }
    expect(authorize(actor("owner_admin"), "rates.read").role).toBe("owner_admin");
  });

  it("a stored level that only repeats the role's default takes no right away; a lower one does (A43 review round 2)", () => {
    const gc = (level: "none" | "read"): Actor => ({ ...actor("general_contractor"), stored: { roleChanges: { pricebook: level }, added: {} } });
    expect(can(actor("general_contractor"), "pricebook.price")).toBe(true);
    expect(can(gc("read"), "pricebook.price")).toBe(true);
    expect(can(gc("read"), "pricebook.read")).toBe(true);
    expect(can(gc("read"), "pricebook.manage")).toBe(false);
    expect(can(gc("none"), "pricebook.price")).toBe(false);
    expect(can(gc("none"), "pricebook.read")).toBe(false);
  });
});

describe("authorize(): A36b's change request action", () => {
  it("change.request: the Owner or an Admin and the General contractor; never Sales, the Project manager or Crew, whatever is stored or granted", () => {
    expect(ACTIONS.slice(-1)).toEqual(A36B_ACTIONS);
    const roles = ["owner_admin", "project_manager", "estimator", "general_contractor", "crew"] as const;
    expect(roles.filter((r) => can(actor(r), "change.request"))).toEqual(["owner_admin", "general_contractor"]);
    for (const r of ["project_manager", "estimator", "crew"] as const) {
      const granted: Actor = { ...actor(r, { internalCostGrant: true, readinessGrant: true, historyConfirmGrant: true }), stored: { roleChanges: { production: "full", cost: "full" }, added: { production: "full", cost: "full" } } };
      expect(can(granted, "change.request"), r).toBe(false);
    }
  });
});
