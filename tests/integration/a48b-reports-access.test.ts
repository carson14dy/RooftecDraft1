import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createWorld, hasDatabase, type Member, type World } from "./helpers";

// A48b: GET /api/me/access answers `may.reports`, the person's level on the Reports area, which the Reports page reads instead of a role name.
// Owner/Admin full; Sales, the Project manager and the General contractor none until a stored Reports Read opens the Sales board. Crew have no office. Synthetic.
describe.skipIf(!hasDatabase)("A48b: may.reports on /api/me/access", () => {
  let w: World;
  let pm: Member;
  let gc: Member;
  const level = async (m: Member) => (await w.request(m, "GET", "/api/me/access")).body.may.reports as string;

  beforeAll(async () => {
    w = await createWorld();
    pm = await w.addMember(w.companyA, "project_manager", "pm-a48b@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc-a48b@company-a.test");
  }, 120_000);
  afterAll(async () => w?.close());

  it("is full for the Owner and none for Sales, the Project manager and the General contractor", async () => {
    expect(await level(w.ownerA)).toBe("full");
    for (const m of [w.estimatorA, pm, gc]) expect(await level(m), m.email).toBe("none");
  });

  it("Crew have no office: /api/me/access answers them 200 with reports none", async () => {
    const r = await w.request(w.crewA, "GET", "/api/me/access");
    expect(r.status).toBe(200);
    expect(r.body.may).toEqual({ logCall: false, reports: "none" });
    expect(r.body.areas.find((a: { area: string }) => a.area === "reports").level).toBe("none");
  });

  it("is read for a member whose stored Reports Read is on, and the same answer sits in areas[]", async () => {
    for (const m of [w.estimatorA, pm, gc]) {
      const set = await w.request(w.ownerA, "POST", "/api/permissions/members", { membershipId: m.membershipId, area: "reports", level: "read" });
      expect(set.status, JSON.stringify(set.body)).toBe(201);
      const body = (await w.request(m, "GET", "/api/me/access")).body;
      expect(body.may.reports, m.email).toBe("read");
      expect(body.areas.find((a: { area: string }) => a.area === "reports").level, m.email).toBe("read");
    }
  });

  it("a stored Reports Full is refused (the area stores Read at most)", async () => {
    const r = await w.request(w.ownerA, "POST", "/api/permissions/members", { membershipId: pm.membershipId, area: "reports", level: "full" });
    expect(r.status).toBe(403);
    expect(await level(pm)).toBe("read");
  });
});
