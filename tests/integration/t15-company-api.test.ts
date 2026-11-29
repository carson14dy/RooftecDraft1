import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createWorld, hasDatabase, type Member, type World } from "./helpers";

// T15 S3-01 (A12a): the company's labor warranty term. Unset until the company types it; no default number exists (question 58: 5 and 10 are a suggestion only).

describe.skipIf(!hasDatabase)("T15: PATCH /company laborWarrantyYears", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld();
  });
  afterAll(async () => w?.close());

  const patch = async (m: Member, extra: Record<string, unknown>) => {
    const company = await w.request(m, "GET", "/api/company");
    return w.request(m, "PATCH", "/api/company", { name: company.body.name, revision: company.body.revision, ...extra });
  };

  it("is null until set, then set, kept, cleared, and validated", async () => {
    expect((await w.request(w.ownerA, "GET", "/api/company")).body.labor_warranty_years).toBeNull();

    const set = await patch(w.ownerA, { laborWarrantyYears: 10 });
    expect(set.status, JSON.stringify(set.body)).toBe(200);
    expect(set.body.labor_warranty_years).toBe(10);

    const kept = await patch(w.ownerA, {});
    expect(kept.status).toBe(200);
    expect(kept.body.labor_warranty_years).toBe(10);

    for (const bad of [0, 100, 2.5, "10", true]) {
      const r = await patch(w.ownerA, { laborWarrantyYears: bad });
      expect([bad, r.status, r.body.error]).toEqual([bad, 400, "invalid"]);
      expect(r.body.message).toBe("laborWarrantyYears is a whole number of years from 1 to 99, or null to clear it.");
    }
    expect((await w.request(w.ownerA, "GET", "/api/company")).body.labor_warranty_years).toBe(10);

    const cleared = await patch(w.ownerA, { laborWarrantyYears: null });
    expect(cleared.status).toBe(200);
    expect(cleared.body.labor_warranty_years).toBeNull();
  });

  it("is Owner/Admin only, and each company has its own", async () => {
    expect((await patch(w.crewA, { laborWarrantyYears: 5 })).status).toBe(403);
    expect((await patch(w.estimatorA, { laborWarrantyYears: 5 })).status).toBe(403);
    expect((await patch(w.ownerA, { laborWarrantyYears: 7 })).status).toBe(200);
    expect((await w.request(w.ownerB, "GET", "/api/company")).body.labor_warranty_years).toBeNull();
  });
});
