import { describe, expect, it } from "vitest";

import { gcMayWrite, mayDoAction, pageReads } from "../../app/pages/project/closeout/data";

// A37 screen: what the page's data layer reads and who writes, asked of the server's own answers (GET /api/me/access, GET /api/projects/:id/gc-assignment). Synthetic values only.
const area = (a: string, level: string, partial: string[] = []) => ({ area: a, level, partial });
// GET /api/me/access, as the server answers it for each role (the quote and leads areas only).
const ACCESS = {
  owner_admin: [area("quote", "full"), area("leads", "full")],
  // The Project manager: Quote at Read with the hand-over a partial right; Leads is not Full but lead.create is a partial right.
  project_manager: [area("quote", "read", ["delivery.handover"]), area("leads", "none", ["lead.create"])],
  estimator: [area("quote", "full"), area("leads", "none", ["lead.create"])],
  // The General contractor's default quote cell is Read, and the hand-over is not one of his rights.
  general_contractor: [area("quote", "read"), area("leads", "none")],
};

describe("what the page reads, by the key the server checks", () => {
  it("reads the review request and the storm watch for the roles that hold delivery.handover and lead.create", () => {
    for (const r of ["owner_admin", "project_manager", "estimator"] as const) expect(pageReads(ACCESS[r]), r).toEqual({ review: true, storm: true });
  });

  it("does not read either for a General contractor whose quote cell is Read: the server would answer 403", () => {
    expect(pageReads(ACCESS.general_contractor)).toEqual({ review: false, storm: false });
  });

  it("answers false for an area that is missing or an answer that is malformed", () => {
    expect(mayDoAction([], "quote", "delivery.handover")).toBe(false);
    expect(mayDoAction([{ area: "quote", level: "read" }], "quote", "delivery.handover")).toBe(false);
    expect(pageReads(null as never)).toEqual({ review: false, storm: false });
  });
});

describe("a General contractor's write, by the server's count rule (gcMayWriteJob)", () => {
  it("writes on a job assigned to him whatever the count", () => {
    expect(gcMayWrite({ assignedToMe: true, generalContractors: 3 })).toBe(true);
  });
  it("writes on a job that is not assigned to him when he is the company's only General contractor", () => {
    expect(gcMayWrite({ assignedToMe: false, generalContractors: 1 })).toBe(true);
  });
  it("does not write on another's job with two or more General contractors, or when the count is not read", () => {
    expect(gcMayWrite({ assignedToMe: false, generalContractors: 2 })).toBe(false);
    expect(gcMayWrite({ assignedToMe: false, generalContractors: null })).toBe(false);
  });
  it("keeps the controls drawn while the assignment is still being read", () => {
    expect(gcMayWrite({ assignedToMe: null, generalContractors: null })).toBe(true);
  });
});
