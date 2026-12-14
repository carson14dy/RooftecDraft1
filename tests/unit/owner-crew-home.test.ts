import { describe, expect, it } from "vitest";

import { ownerCrewHome } from "../../app/lib/launch";

// Owner finish (Carson, 2026-12-14): the Owner who opens the parked crew phone goes to the office.
const JOB = "3f2b8c1e-5d4a-4e7b-9c10-2a6f8d0b1e34";

describe("ownerCrewHome", () => {
  it("sends the Owner with a job to that job's Production tab", () => {
    expect(ownerCrewHome("owner_admin", JOB)).toBe(`/projects/${JOB}/production`);
  });
  it("sends the Owner without a job, or with a bad one, to the Dashboard", () => {
    expect(ownerCrewHome("owner_admin", null)).toBe("/");
    expect(ownerCrewHome("owner_admin", "")).toBe("/");
    expect(ownerCrewHome("owner_admin", "../../x")).toBe("/");
    expect(ownerCrewHome("owner_admin", `${JOB}/../x`)).toBe("/");
  });
  it("leaves crew, every other role and an unknown role alone", () => {
    for (const r of ["crew", "project_manager", "sales", "general_contractor", undefined]) {
      expect(ownerCrewHome(r, JOB)).toBeNull();
    }
  });
  it("keeps the Owner on the crew page while this device holds photos not yet on the server (recovery)", () => {
    expect(ownerCrewHome("owner_admin", JOB, 1)).toBeNull();
    expect(ownerCrewHome("owner_admin", null, 3)).toBeNull();
    expect(ownerCrewHome("owner_admin", null, 0)).toBe("/");
  });
});
