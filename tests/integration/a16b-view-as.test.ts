import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { readViewer } from "../../server/viewer";
import { createWorld, hasDatabase, type Member, type World } from "./helpers";

// A16b (plan 1.4, 1.4a; invariant 8): View as, the Owner's or an Admin's read-only preview held by the server. The flag is one column on
// the server's own session record (migration 046); while it is set every read is the previewed person's own read, every change is
// refused with "Viewing as Gabe: read only", and the start and stop are audit rows. Gabe and Eli are Sales, Allen is the Project manager,
// Jaran is the General contractor. Synthetic data only.
describe.skipIf(!hasDatabase)("A16b: View as", () => {
  let w: World;
  let gabe: Member;
  let eli: Member;
  let allen: Member;
  let jaran: Member;
  let ownerB2: Member;
  const get = (m: Member | null, path: string) => w.request(m, "GET", path);
  const start = (m: Member, who: Member) => w.request(m, "POST", "/api/view-as", { membershipId: who.membershipId });
  const stop = (m: Member) => w.request(m, "DELETE", "/api/view-as");
  const flagOf = async (m: Member) => (await w.pool.query<{ f: string | null }>(`select "viewAsMembershipId" as f from auth_session where "userId" = $1`, [m.userId])).rows.map((r) => r.f);
  /** Six reads whose answers differ by role. */
  // The seventh and eighth are amount routes on a job Gabe sold, so A15's job scope and amount stripping run too. The test world returns
  // status and parsed body only; the body (with `amountsWithheld`) is the whole answer here, as no route in this set sets a header.
  let soldId = "";
  const routes = () => ["/api/me", "/api/me/access", "/api/company", "/api/projects", "/api/members", "/api/company/revenue-switch", `/api/projects/${soldId}/quote`, `/api/projects/${soldId}`];
  const seen = async (m: Member) => Promise.all(routes().map(async (p) => { const r = await get(m, p); return `${r.status} ${JSON.stringify(r.body)}`; }));
  const cookieOf = async (m: Member) => {
    const res = await fetch(`${w.baseURL}/api/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin: w.baseURL }, body: JSON.stringify({ email: m.email, password: m.password }) });
    return res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  };
  const auditRows = async () => (await w.pool.query<{ action: string; actor_user_id: string; after: any; before: any }>("select action, actor_user_id, after, before from audit_event where table_name = 'view_as' and company_id = $1 order by id", [w.companyA])).rows;

  beforeAll(async () => {
    w = await createWorld();
    gabe = await w.addMember(w.companyA, "estimator", "gabe@company-a.test");
    eli = await w.addMember(w.companyA, "estimator", "eli@company-a.test");
    allen = await w.addMember(w.companyA, "project_manager", "allen@company-a.test");
    jaran = await w.addMember(w.companyA, "general_contractor", "jaran@company-a.test");
    ownerB2 = await w.addMember(w.companyB, "estimator", "kim@company-b.test");
    await w.pool.query(`update auth_user set name = 'Gabe' where id = $1`, [gabe.userId]);
    const made = await w.request(gabe, "POST", "/api/projects", { idempotencyKey: randomUUID(), workType: "replacement", leadSource: "phone_call", nextAction: "Call", nextActionDue: "2026-12-20", property: { lat: 43.61, lng: -96.71 } });
    if (made.status !== 201) throw new Error(`project: ${made.status} ${JSON.stringify(made.body)}`);
    soldId = made.body.project.id;
    // The Owner adds a permission for Gabe only (1.4a), and turns the Project manager's revenue switch on (A16a): a read as them follows both.
    await w.request(w.ownerA, "POST", "/api/permissions/members", { membershipId: gabe.membershipId, area: "payments", level: "read" });
    await w.request(w.ownerA, "POST", "/api/company/revenue-switch", { role: "project_manager", on: true, confirmed: true });
  }, 120_000);
  afterAll(async () => {
    await w?.close();
  });

  it("keeps the flag only on the server's session record: no header, cookie, body or session update the browser sends turns it on", async () => {
    expect(await flagOf(w.ownerA)).toEqual([null]);
    const me = (await get(w.ownerA, "/api/me")).body;
    // Cookies of the same name and Better Auth's own session update with the field in the body: none sets it.
    const forged = await w.request({ ...w.ownerA, cookie: `${w.ownerA.cookie}; viewAs=${gabe.membershipId}; view_as=${gabe.membershipId}` }, "POST", "/api/auth/update-session", { viewAsMembershipId: gabe.membershipId });
    expect(forged.status).toBe(400);
    expect(await flagOf(w.ownerA)).toEqual([null]);
    expect((await get(w.ownerA, "/api/me")).body).toEqual(me);
    expect(me.role).toBe("owner_admin");
    // Only an Owner/Admin starts it, and only on an active Project manager, Sales or General contractor of the same company.
    for (const who of [gabe, allen, jaran, w.estimatorA, w.crewA]) expect((await start(who, eli)).status, who.email).toBe(403);
    expect(await flagOf(gabe)).toEqual([null]);
    for (const bad of [w.ownerA.membershipId, w.crewA.membershipId, ownerB2.membershipId, "not-a-uuid"]) {
      expect((await w.request(w.ownerA, "POST", "/api/view-as", { membershipId: bad })).status, bad).toBe(404);
    }
    expect(await flagOf(w.ownerA)).toEqual([null]);
  });

  it("answers six reads as Gabe byte for byte as Gabe's own session does, with his added permission and the revenue switch of his role", async () => {
    const own = await seen(gabe);
    expect((await start(w.ownerA, gabe)).status).toBe(200);
    expect(await flagOf(w.ownerA)).toEqual([gabe.membershipId]);
    expect(await seen(w.ownerA)).toEqual(own);
    expect((await get(w.ownerA, "/api/me")).body.role).toBe("estimator");
    // The Owner's own routes are refused as Gabe's are (company.configure), not answered with the Owner's.
    expect((await get(w.ownerA, "/api/company/revenue-switch")).status).toBe(403);
    // Switching to the Project manager and back: each answer is that person's own, including the revenue switch.
    for (const who of [allen, eli, jaran]) {
      const theirs = await seen(who);
      expect((await start(w.ownerA, who)).status).toBe(200);
      expect(await seen(w.ownerA), who.email).toEqual(theirs);
    }
    expect((await get(w.ownerA, "/api/me")).body.revenueTotals).toBe(false);
    // On purpose: the previewed role's own switch decides, even with the Owner's own switch off (the Owner controls both switches, so
    // nothing is widened; open item for Carson in docs/tasks/A16b.md).
    expect((await get(gabe, "/api/me")).body.revenueTotals).toBe(false);
    expect((await w.request(w.ownerA, "GET", "/api/me")).body.revenueTotals).toBe(false);
    expect((await start(w.ownerA, allen)).status).toBe(200);
    expect((await get(w.ownerA, "/api/me")).body.revenueTotals).toBe(true);
    const viewer = await readViewer(w.auth, w.requests, new Headers({ cookie: w.ownerA.cookie }));
    expect(viewer).toMatchObject({ userId: allen.userId, role: "project_manager", previewing: true });
    expect(viewer?.viewAsChoices).toBeUndefined();
    expect((await stop(w.ownerA)).status).toBe(200);
  });

  it("never grants an action the real role lacks, and refuses every change with the one line", async () => {
    // Gabe's own session cannot write what the Owner's can; the preview cannot either, and an action Gabe has is still refused (read only).
    expect((await start(w.ownerA, gabe)).status).toBe(200);
    const asGabe = await w.request(w.ownerA, "POST", "/api/projects", { workType: "replacement" });
    expect(asGabe.status).toBe(403);
    expect(asGabe.body.message).toBe("Viewing as Gabe: read only");
    for (const [method, path, body] of [
      ["POST", "/api/company/revenue-switch", { role: "estimator", on: true, confirmed: true }],
      ["PATCH", "/api/company", { name: "Renamed", revision: 1 }],
      ["POST", "/api/permissions/members", { membershipId: eli.membershipId, area: "payments", level: "read" }],
      ["PUT", "/api/me/language", { language: "es" }],
    ] as const) {
      const r = await w.request(w.ownerA, method, path, body);
      expect([r.status, r.body.message], `${method} ${path}`).toEqual([403, "Viewing as Gabe: read only"]);
    }
    // Nothing was written: the company, the language and the switch are as they were.
    expect((await w.pool.query("select name from company where id = $1", [w.companyA])).rows[0].name).toBe("Company A Roofing");
    expect((await w.pool.query("select count(*)::int as n from revenue_visibility where role = 'estimator'")).rows[0].n).toBe(0);
    expect((await w.pool.query("select language from membership where id = $1", [w.ownerA.membershipId])).rows[0].language).toBe("en");
    // A person who is no longer viewable (revoked, or made an Admin) ends the narrowing: the Owner's own answer, not a wider one for them.
    await w.pool.query("update membership set revoked_at = now() where id = $1", [gabe.membershipId]);
    expect((await get(w.ownerA, "/api/me")).body.role).toBe("owner_admin");
    await w.pool.query("update membership set revoked_at = null where id = $1", [gabe.membershipId]);
    expect((await stop(w.ownerA)).status).toBe(200);
    expect((await w.request(w.ownerA, "PUT", "/api/me/language", { language: "en" })).status).toBe(200);
  });

  it("refuses Better Auth's own changes while previewing (update-user, change-password, revoke-sessions); sign-out and stop still work and sign-out writes the stop row", async () => {
    const owner = { ...w.ownerA, cookie: await cookieOf(w.ownerA) }; // its own session, so signing out leaves the others alone
    const name = async () => (await w.pool.query<{ name: string }>("select name from auth_user where id = $1", [w.ownerA.userId])).rows[0]!.name;
    const before = await name();
    expect((await start(owner, gabe)).status).toBe(200);
    for (const [path, body] of [
      ["/api/auth/update-user", { name: "Changed" }],
      ["/api/auth/change-password", { currentPassword: w.ownerA.password, newPassword: "Another-pass-12345" }],
      ["/api/auth/revoke-sessions", {}],
      ["/api/auth/revoke-other-sessions", {}],
    ] as const) {
      const r = await w.request(owner, "POST", path, body);
      expect([r.status, r.body.message], path).toEqual([403, "Viewing as Gabe: read only"]);
    }
    expect(await name()).toBe(before);
    expect((await get(owner, "/api/me")).status).toBe(200); // the session survived revoke-sessions
    const n = (await auditRows()).length;
    expect((await w.request(owner, "POST", "/api/auth/sign-out", {})).status).toBe(200);
    expect((await get(owner, "/api/me")).status).toBe(401);
    const added = (await auditRows()).slice(n);
    expect(added.map((r) => [r.action, r.actor_user_id])).toEqual([["delete", w.ownerA.userId]]);
    // Stop with the previewed person no longer viewable still writes its row.
    const again = { ...w.ownerA, cookie: await cookieOf(w.ownerA) };
    expect((await start(again, eli)).status).toBe(200);
    await w.pool.query("update membership set revoked_at = now() where id = $1", [eli.membershipId]);
    const m = (await auditRows()).length;
    expect((await stop(again)).status).toBe(200);
    expect((await auditRows()).slice(m).map((r) => r.action)).toEqual(["delete"]);
    await w.pool.query("update membership set revoked_at = null where id = $1", [eli.membershipId]);
    await w.request(again, "POST", "/api/auth/sign-out", {});
  });

  it("keeps company separation: the preview names only people of the session's company, and company B sees nothing of it", async () => {
    expect((await start(w.ownerA, ownerB2)).status).toBe(404);
    expect((await start(w.ownerB, gabe)).status).toBe(404);
    expect(await flagOf(w.ownerB)).toEqual([null]);
    expect((await start(w.ownerA, gabe)).status).toBe(200);
    // Company B's Owner reads company B's rows, unchanged; Company A's preview shows no company B row.
    expect((await get(w.ownerB, "/api/company")).body.name).toBe("Company B Roofing");
    expect((await get(w.ownerA, "/api/company")).body.name).toBe("Company A Roofing");
    expect(JSON.stringify((await get(w.ownerA, "/api/members")).body)).not.toContain("company-b");
    expect((await stop(w.ownerA)).status).toBe(200);
  });

  it("writes an audit row for each start and stop, by the real Owner", async () => {
    const rows = auditRows;
    const n = (await rows()).length;
    expect((await start(w.ownerA, eli)).status).toBe(200);
    expect((await stop(w.ownerA)).status).toBe(200);
    const added = (await rows()).slice(n);
    expect(added.map((r) => r.action)).toEqual(["insert", "delete"]);
    expect(added.every((r) => r.actor_user_id === w.ownerA.userId)).toBe(true);
    expect(added[0]!.after).toMatchObject({ id: eli.membershipId, role: "estimator" });
    expect(added[1]!.before).toMatchObject({ id: eli.membershipId });
    expect(await flagOf(w.ownerA)).toEqual([null]);
  });
});
