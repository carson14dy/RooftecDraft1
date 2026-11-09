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
  ...(["material.read", "material.manage", "crew.manage", "schedule.manage", "readiness.read", "readiness.sign", "closeout.read", "closeout.manage"] as Action[]),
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

/** MX3's action, right before MX4's (2026-11-08): the shared NOAA storm data. */
const MX3_ACTIONS: Action[] = ["storm.read"];

/** T15's actions, at the very end of ACTIONS (after MX4's). */
const T15_ACTIONS: Action[] = [
  "material.read",
  "material.manage",
  "crew.manage",
  "schedule.manage",
  "readiness.read",
  "readiness.sign",
  "workorder.decide",
  "closeout.read",
  "closeout.manage",
];
const T15_NON_CREW: Action[] = T15_ACTIONS.filter((a) => a !== "workorder.decide");

/** The actions before T15's, for the older position checks. */
const BEFORE_T15 = () => ACTIONS.slice(0, ACTIONS.length - T15_ACTIONS.length);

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
  "property.read",
  "measurement.read",
  "measurement.write",
  "estimate.read",
  "estimate.prepare",
  "pricebook.read",
  "agreement.read",
  "storm.read",
  "canvass.read",
  "canvass.record",
];

describe("authorize()", () => {
  it("gives Owner/Admin every action", () => {
    for (const a of ACTIONS) expect(can(actor("owner_admin"), a), a).toBe(true);
  });

  it("denies Crew prices, money, members, audit, sources and other people's photos", () => {
    for (const a of CREW_DENIED) expect(can(actor("crew"), a), a).toBe(false);
    expect(ACTIONS.filter((a) => can(actor("crew"), a))).toEqual(["company.read", "evidence.append", "job.read", "photo.upload", "workorder.decide"]);
  });

  it("gives the Estimator exactly measurements, drafts and the pricebook's states, with no approval or internal cost", () => {
    expect(ACTIONS.filter((a) => can(actor("estimator"), a))).toEqual(ESTIMATOR_ALLOWED);
    for (const a of ["rates.read", "cost.read", "member.manage", "pricebook.manage", "project.read", "project.manage", "property.manage", "history.confirm", "export.create", "crew.assign"] as const) {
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
    expect(BEFORE_T15().slice(-9, -6)).toEqual(T13_ACTIONS);
    expect(T13_ACTIONS.filter((a) => can(actor("owner_admin"), a))).toEqual(T13_ACTIONS);
    expect(T13_ACTIONS.filter((a) => can(actor("estimator"), a))).toEqual(["agreement.read"]);
    expect(T13_ACTIONS.filter((a) => can(actor("crew"), a))).toEqual([]);
    const granted = actor("estimator", { internalCostGrant: true, historyConfirmGrant: true, readinessGrant: true });
    expect(T13_ACTIONS.filter((a) => can(granted, a))).toEqual(["agreement.read"]);
  });

  it("places T14's actions at the end; Owner/Admin has both, an Estimator and Crew none, and no grant adds one", () => {
    expect(BEFORE_T15().slice(-6, -4)).toEqual(T14_ACTIONS);
    expect(T14_ACTIONS.filter((a) => can(actor("owner_admin"), a))).toEqual(T14_ACTIONS);
    expect(T14_ACTIONS.filter((a) => can(actor("estimator"), a))).toEqual([]);
    expect(T14_ACTIONS.filter((a) => can(actor("crew"), a))).toEqual([]);
    const granted = actor("estimator", { internalCostGrant: true, historyConfirmGrant: true, readinessGrant: true });
    expect(T14_ACTIONS.filter((a) => can(granted, a))).toEqual([]);
  });

  it("places MX4's actions at the end; the Estimator reads and records canvassing, only Owner/Admin manages it, Crew never", () => {
    expect(BEFORE_T15().slice(-3)).toEqual(MX4_ACTIONS);
    expect(MX4_ACTIONS.filter((a) => can(actor("owner_admin"), a))).toEqual(MX4_ACTIONS);
    expect(MX4_ACTIONS.filter((a) => can(actor("estimator"), a))).toEqual(["canvass.read", "canvass.record"]);
    expect(MX4_ACTIONS.filter((a) => can(actor("crew"), a))).toEqual([]);
    const granted = actor("estimator", { internalCostGrant: true, historyConfirmGrant: true, readinessGrant: true });
    expect(MX4_ACTIONS.filter((a) => can(granted, a))).toEqual(["canvass.read", "canvass.record"]);
  });

  it("places MX3's storm.read right before MX4's; Owner/Admin and the Estimator have it, Crew never, and no grant gives it to Crew", () => {
    expect(BEFORE_T15().slice(-4, -3)).toEqual(MX3_ACTIONS);
    expect(MX3_ACTIONS.filter((a) => can(actor("owner_admin"), a))).toEqual(MX3_ACTIONS);
    expect(MX3_ACTIONS.filter((a) => can(actor("estimator"), a))).toEqual(MX3_ACTIONS);
    expect(MX3_ACTIONS.filter((a) => can(actor("crew"), a))).toEqual([]);
    const crewGranted = actor("crew", { internalCostGrant: true, historyConfirmGrant: true, readinessGrant: true });
    expect(MX3_ACTIONS.filter((a) => can(crewGranted, a))).toEqual([]);
  });

  it("lets an Estimator's grants add internal costs and roof-history confirmation, and nothing else", () => {
    const costs = actor("estimator", { internalCostGrant: true });
    expect(ACTIONS.filter((a) => can(costs, a) && !ESTIMATOR_ALLOWED.includes(a))).toEqual(["rates.read", "cost.read", "material.read"]);
    const history = actor("estimator", { historyConfirmGrant: true });
    expect(ACTIONS.filter((a) => can(history, a) && !ESTIMATOR_ALLOWED.includes(a))).toEqual(["history.confirm"]);
    // The readiness grant is Stage C's authorized PM; it opens no T11 action.
    expect(ACTIONS.filter((a) => can(actor("estimator", { readinessGrant: true }), a) && !ESTIMATOR_ALLOWED.includes(a))).toEqual(["readiness.read", "readiness.sign"]);
  });

  it("places T15's nine actions at the end; Owner/Admin has all, Crew only workorder.decide, and grants add what the plan says", () => {
    expect(ACTIONS.slice(-9)).toEqual(T15_ACTIONS);
    expect(T15_ACTIONS.filter((a) => can(actor("owner_admin"), a))).toEqual(T15_ACTIONS);
    expect(T15_ACTIONS.filter((a) => can(actor("crew"), a))).toEqual(["workorder.decide"]);
    expect(T15_ACTIONS.filter((a) => can(actor("estimator"), a))).toEqual([]);
    const crewGranted = actor("crew", { internalCostGrant: true, historyConfirmGrant: true, readinessGrant: true });
    for (const a of T15_NON_CREW) expect(can(crewGranted, a), a).toBe(false);
    expect(can(crewGranted, "workorder.decide")).toBe(true);
  });

  it("gives an Estimator with the readiness grant readiness.read and readiness.sign only", () => {
    const pm = actor("estimator", { readinessGrant: true });
    expect(T15_ACTIONS.filter((a) => can(pm, a))).toEqual(["readiness.read", "readiness.sign"]);
    for (const a of ["material.read", "material.manage", "crew.manage", "schedule.manage", "workorder.decide", "closeout.read", "closeout.manage", "payment.read"] as const) {
      expect(can(pm, a), a).toBe(false);
    }
  });

  it("gives an Estimator with the internal-cost grant material.read but not material.manage", () => {
    const costs = actor("estimator", { internalCostGrant: true });
    expect(can(costs, "material.read")).toBe(true);
    expect(can(costs, "material.manage")).toBe(false);
    expect(T15_ACTIONS.filter((a) => can(costs, a))).toEqual(["material.read"]);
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
});
