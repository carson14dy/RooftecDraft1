import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { readViewer } from "../../server/viewer";
import { createWorld, hasDatabase, type World } from "./helpers";

// A4: the office layout reads the signed-in person once, on the server (server/viewer.ts, app/routes/_office.tsx).
// The company comes from the session and the role from the membership, inside the tenant context, as for every API
// request (invariant 8): each member gets their own name, role and company, and a request without a session or with
// a revoked membership gets nobody. Synthetic companies and members only.
describe.skipIf(!hasDatabase)("A4: the viewer the office layout reads", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld();
  }, 120_000);
  afterAll(async () => {
    await w?.close();
  });

  const headers = (cookie: string) => new Headers(cookie ? { cookie } : {});

  it("is each member's own name, role and company", async () => {
    for (const [m, role, company] of [
      [w.ownerA, "owner_admin", "Company A Roofing"],
      [w.estimatorA, "estimator", "Company A Roofing"],
      [w.crewA, "crew", "Company A Roofing"],
      [w.ownerB, "owner_admin", "Company B Roofing"],
    ] as const) {
      const v = await readViewer(w.auth, w.requests, headers(m.cookie));
      expect(v, m.email).toMatchObject({ userId: m.userId, id: m.membershipId, name: m.email.split("@")[0], role, companyName: company, language: "en", teamName: "Team 1" });
    }
  });

  it("is nobody without a session, with a cookie that is not one, or after the membership is revoked", async () => {
    expect(await readViewer(w.auth, w.requests, headers(""))).toBeNull();
    expect(await readViewer(w.auth, w.requests, headers("better-auth.session_token=not-a-session"))).toBeNull();
    await w.pool.query("update membership set revoked_at = now() where id = $1", [w.estimatorA.membershipId]);
    expect(await readViewer(w.auth, w.requests, headers(w.estimatorA.cookie))).toBeNull();
  });
});
