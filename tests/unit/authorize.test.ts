import { describe, expect, it } from "vitest";

import { ACTIONS, type Action, type Actor, authorize, can, HttpError } from "../../server/authorize";

// The starting matrix (permissions.md). Every Crew cell that must be denied is listed, so a change to the
// matrix that grants one fails here before any route test runs.
const actor = (role: Actor["role"]): Actor => ({ userId: "u", companyId: "c", membershipId: "m", role, readinessGrant: false });

const CREW_DENIED: Action[] = [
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
];

describe("authorize()", () => {
  it("gives Owner/Admin every action", () => {
    for (const a of ACTIONS) expect(can(actor("owner_admin"), a), a).toBe(true);
  });

  it("denies Crew prices, money, members, audit, sources and other people's photos", () => {
    for (const a of CREW_DENIED) expect(can(actor("crew"), a), a).toBe(false);
    expect(ACTIONS.filter((a) => can(actor("crew"), a))).toEqual(["company.read", "evidence.append", "job.read", "photo.upload"]);
  });

  it("keeps Estimators away from rates and approvals until Stage C settles their cells", () => {
    expect(can(actor("estimator"), "rates.read")).toBe(false);
    expect(can(actor("estimator"), "member.manage")).toBe(false);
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
