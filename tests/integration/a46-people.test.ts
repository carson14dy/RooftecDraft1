import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { attemptWithMessage } from "./agreement-helpers";
import { createWorld, hasDatabase, type Member, newProject, type World } from "./helpers";
import { asMember } from "./payment-sql-helpers";

// A46 (T1): the People rules on the server. The Owner is the one marked Owner/Admin; an Admin is any other owner_admin member.
// Every refusal answers 403 with an error code, never a 500, and the database says the same. Synthetic values only.
// The expired crew document that blocks a readiness sign-off already exists: db/migrations/031_readiness.sql:218-221 (code
// crew_document_expired), tested in tests/integration/t15-readiness-sql.test.ts:424-425.

describe.skipIf(!hasDatabase)("A46: People rules", () => {
  let w: World;
  let admin: Member;
  let admin2: Member;
  let pm: Member;
  let sales: Member;
  let gc: Member;
  const rows = async () => (await w.request(w.ownerA, "GET", "/api/members")).body as Array<{ id: string; user_id: string; role: string; revision: number; revoked_at: string | null }>;
  const rowOf = async (m: Member) => (await rows()).find((r) => r.user_id === m.userId)!;
  const patch = async (as: Member, target: Member, role: string, extra: Record<string, unknown> = {}) => {
    const r = await rowOf(target);
    return w.request(as, "PATCH", `/api/members/${r.id}`, { role, revision: r.revision, ...extra });
  };
  const revoke = async (as: Member, target: Member) => w.request(as, "DELETE", `/api/members/${(await rowOf(target)).id}`);
  const refused = (r: { status: number; body: { error?: string; code?: string } }, code: string) => {
    expect(r.status, JSON.stringify(r.body)).toBe(403);
    expect(JSON.stringify(r.body)).toContain(code);
  };
  const audits = async (table: string, id: string) =>
    (await w.pool.query<{ action: string; actor_user_id: string | null; at: Date; after: Record<string, unknown> }>(
      "select action, actor_user_id, at, after from audit_event where table_name = $1 and record_id = $2 order by id", [table, id])).rows;

  beforeAll(async () => {
    w = await createWorld();
    admin = await w.addMember(w.companyA, "owner_admin", "admin@a46.test");
    admin2 = await w.addMember(w.companyA, "owner_admin", "admin2@a46.test");
    pm = await w.addMember(w.companyA, "project_manager", "pm@a46.test");
    sales = await w.addMember(w.companyA, "estimator", "sales@a46.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc@a46.test");
  }, 180_000);
  afterAll(async () => {
    await w?.close();
  });

  it("lets only the Owner make, demote or remove an Admin, each refusal with a code", async () => {
    refused(await patch(admin, sales, "owner_admin"), "owner_only_admin");
    refused(await patch(admin, admin2, "estimator"), "owner_only_admin");
    refused(await revoke(admin, admin2), "owner_only_admin");
    refused(await w.request(admin, "POST", "/api/members", { role: "owner_admin", email: "x@a46.test", name: "X" }), "owner_only_admin");
    // The database says the same.
    expect(await asMember(w, admin, (c) => attemptWithMessage(c, "update membership set role = 'estimator' where id = $1", [admin2.membershipId]))).toMatch(/^42501/);
    expect(await asMember(w, admin, (c) => attemptWithMessage(c, "update membership set revoked_at = now() where id = $1", [admin2.membershipId]))).toMatch(/^42501/);
    // The Owner does all three.
    expect((await patch(w.ownerA, sales, "owner_admin")).status).toBe(200);
    expect((await patch(w.ownerA, sales, "estimator")).status).toBe(200);
    expect((await patch(w.ownerA, admin2, "estimator")).status).toBe(200);
    expect((await patch(w.ownerA, admin2, "owner_admin")).status).toBe(200);
    expect((await revoke(w.ownerA, admin2)).status).toBe(200);
    await w.pool.query("update membership set revoked_at = null where id = $1", [admin2.membershipId]);
  });

  it("lets nobody change the Owner's role or revoke the Owner", async () => {
    for (const as of [w.ownerA, admin]) {
      refused(await patch(as, w.ownerA, "project_manager"), "owner_locked");
      refused(await revoke(as, w.ownerA), "owner_locked");
    }
    const owner = await rowOf(w.ownerA);
    expect(await asMember(w, admin, (c) => attemptWithMessage(c, "update membership set role = 'estimator' where id = $1", [owner.id]))).toMatch(/^42501/);
    expect(await asMember(w, w.ownerA, (c) => attemptWithMessage(c, "update membership set revoked_at = now() where id = $1", [owner.id]))).toMatch(/^42501/);
  });

  it("refuses an Admin removing themselves, and a member of another company reading this company's people", async () => {
    refused(await revoke(admin, admin), "owner_only_admin");
    expect((await rowOf(admin)).revoked_at).toBeNull();
    expect([403, 404]).toContain((await w.request(w.ownerB, "GET", `/api/members/${sales.membershipId}/devices`)).status);
    expect([403, 404]).toContain((await w.request(w.ownerB, "GET", `/api/members/${sales.membershipId}/commission`)).status);
    expect([403, 404]).toContain((await w.request(w.ownerB, "DELETE", `/api/members/${sales.membershipId}`)).status);
  });

  it("lets nobody change their own role", async () => {
    refused(await patch(w.ownerA, w.ownerA, "estimator"), "owner_locked");
    refused(await patch(admin, admin, "estimator"), "own_role");
    // A Project manager cannot manage people at all; the refusal is the same 403.
    expect((await patch(pm, pm, "owner_admin")).status).toBe(403);
    expect((await rowOf(admin)).role).toBe("owner_admin");
    expect((await rowOf(pm)).role).toBe("project_manager");
  });

  it("lets the Owner or an Admin change a non-Admin role and add a permission, and refuses everyone else", async () => {
    for (const as of [w.ownerA, admin]) {
      expect((await patch(as, sales, "project_manager")).status).toBe(200);
      expect((await patch(as, sales, "estimator")).status).toBe(200);
      expect((await w.request(as, "POST", "/api/permissions/members", { membershipId: gc.membershipId, area: "payments", level: "read" })).status).toBe(201);
      expect((await w.request(as, "POST", "/api/permissions/members", { membershipId: gc.membershipId, area: "payments", level: "removed" })).status).toBe(201);
    }
    for (const as of [sales, pm, gc, w.crewA]) {
      expect((await patch(as, gc, "crew")).status, as.email).toBe(403);
      expect((await w.request(as, "POST", "/api/permissions/members", { membershipId: gc.membershipId, area: "payments", level: "read" })).status, as.email).toBe(403);
      expect((await w.request(as, "POST", "/api/members", { role: "crew", email: `n-${as.userId}@a46.test`, name: "N" })).status, as.email).toBe(403);
      expect(await asMember(w, as, (c) => attemptWithMessage(c, "update membership set role = 'crew' where id = $1", [gc.membershipId])), as.email).toMatch(/^42501/);
      expect(
        await asMember(w, as, (c) => attemptWithMessage(c, "insert into member_permission (company_id, membership_id, area, level) values (app_company_id(), $1, 'payments', 'read')", [gc.membershipId])),
        as.email,
      ).toMatch(/^42501/);
    }
  });

  it("invites Admin (Owner only), Project manager, Sales, General contractor and Crew, and refuses any other role", async () => {
    for (const role of ["owner_admin", "project_manager", "estimator", "general_contractor", "crew"]) {
      const r = await w.request(w.ownerA, "POST", "/api/members", { role, email: `${role}@a46.test`, name: role });
      expect(r.status, `${role} ${JSON.stringify(r.body)}`).toBe(201);
      expect(r.body.member.role).toBe(role);
    }
    for (const role of ["owner", "admin", "customer", ""]) {
      expect((await w.request(w.ownerA, "POST", "/api/members", { role, email: `bad-${role}@a46.test`, name: "Bad" })).status, role).toBe(400);
    }
  });

  it("refuses a fixed lock with its reason, and shows who added a permission and when, and that it can be removed", async () => {
    const locked = await w.request(w.ownerA, "POST", "/api/permissions/members", { membershipId: gc.membershipId, area: "quote", level: "full" });
    expect(locked.status).toBe(403);
    expect(locked.body.error ?? locked.body.code).toBe("locked");
    expect(JSON.stringify(locked.body)).toMatch(/database refuses|Locked|never given/);
    expect((await w.request(admin, "POST", "/api/permissions/members", { membershipId: gc.membershipId, area: "payments", level: "read" })).status).toBe(201);
    const shown = (await w.request(w.ownerA, "GET", "/api/permissions")).body.added as Array<{ membership_id: string; area: string; created_by: string; created_at: string }>;
    const mine = shown.find((a) => a.membership_id === gc.membershipId && a.area === "payments")!;
    expect(mine.created_by).toBe(admin.userId);
    expect(Number.isNaN(Date.parse(mine.created_at))).toBe(false);
    expect((await w.request(w.ownerA, "POST", "/api/permissions/members", { membershipId: gc.membershipId, area: "payments", level: "removed" })).status).toBe(201);
    const after = (await w.request(w.ownerA, "GET", "/api/permissions")).body.added as Array<{ membership_id: string; area: string }>;
    expect(after.some((a) => a.membership_id === gc.membershipId && a.area === "payments")).toBe(false);
  });

  it("lets the General contractor change a crew record's pay rate, and refuses pay-to and terms", async () => {
    const made = await w.request(w.ownerA, "POST", "/api/crew-members", { idempotencyKey: "a46-crew-key-1", displayName: "Synthetic Crew A46", trades: ["shingle"], payTo: "Synthetic Payee LLC", paymentTerms: "net 15", rateOverride: "40.00", form1099: true });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const id = made.body.crewMember.id as string;
    const rev = made.body.crewMember.revision as number;
    const ok = await w.request(gc, "PATCH", `/api/crew-members/${id}`, { revision: rev, rateOverride: "42.50" });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    for (const body of [{ payTo: "Someone Else" }, { paymentTerms: "net 60" }]) {
      expect((await w.request(gc, "PATCH", `/api/crew-members/${id}`, { revision: ok.body.crewMember.revision, ...body })).status).toBe(403);
    }
    expect(await asMember(w, gc, (c) => attemptWithMessage(c, "update crew_member set pay_to = 'x' where id = $1", [id]))).toMatch(/^42501/);
    expect(await asMember(w, gc, (c) => attemptWithMessage(c, "update crew_member set payment_terms = 'x' where id = $1", [id]))).toMatch(/^42501/);
  });

  it("writes an audit row naming the actor for each People change", async () => {
    // Invite: a membership insert by the Owner.
    const inv = await w.request(w.ownerA, "POST", "/api/members", { role: "crew", email: "audit-crew@a46.test", name: "Audit Crew" });
    expect(inv.status).toBe(201);
    const invited = await audits("membership", inv.body.member.id);
    expect(invited.map((a) => [a.action, a.actor_user_id])).toEqual([["insert", w.ownerA.userId]]);
    // Role change, Admin made and removed, grant switched, access removed: membership updates by the acting person.
    const target = await w.addMember(w.companyA, "estimator", "audit-target@a46.test");
    const tid = target.membershipId;
    expect((await patch(admin, target, "project_manager")).status).toBe(200);
    expect((await patch(w.ownerA, target, "owner_admin")).status).toBe(200);
    expect((await patch(w.ownerA, target, "estimator")).status).toBe(200);
    expect((await patch(admin, target, "estimator", { readinessGrant: true })).status).toBe(200);
    expect((await revoke(admin, target)).status).toBe(200);
    const trail = await audits("membership", tid);
    expect(trail.map((a) => [a.action, a.actor_user_id])).toEqual([
      ["insert", null],
      ["role_change", admin.userId],
      ["role_change", w.ownerA.userId],
      ["role_change", w.ownerA.userId],
      ["update", admin.userId],
      ["update", admin.userId],
    ]);
    // The rows hold what changed, not only that something did.
    expect(trail[1]!.after.role).toBe("project_manager");
    expect(trail[2]!.after.role).toBe("owner_admin");
    expect(trail[3]!.after.role).toBe("estimator");
    expect(trail[4]!.after.readiness_grant).toBe(true);
    expect(trail[4]!.after.revoked_at ?? null).toBeNull();
    expect(trail[5]!.after.revoked_at ?? null).not.toBeNull();
    // The Owner removes an Admin: the same audit shape, naming the Owner.
    const fresh = await w.addMember(w.companyA, "owner_admin", "audit-admin@a46.test");
    expect((await revoke(w.ownerA, fresh)).status).toBe(200);
    const gone = await audits("membership", fresh.membershipId);
    const last = gone[gone.length - 1]!;
    expect(last.actor_user_id).toBe(w.ownerA.userId);
    expect(last.after.role).toBe("owner_admin");
    expect(last.after.revoked_at ?? null).not.toBeNull();
    // A permission added and removed: member_permission inserts, by the acting person.
    expect((await w.request(admin, "POST", "/api/permissions/members", { membershipId: gc.membershipId, area: "payments", level: "read" })).status).toBe(201);
    expect((await w.request(w.ownerA, "POST", "/api/permissions/members", { membershipId: gc.membershipId, area: "payments", level: "removed" })).status).toBe(201);
    const perms = (await w.pool.query<{ actor_user_id: string; after: { level: string; membership_id: string } }>(
      "select actor_user_id, after from audit_event where table_name = 'member_permission' and after ->> 'membership_id' = $1 order by id desc limit 2", [gc.membershipId])).rows;
    expect(perms.map((p) => [p.after.level, p.actor_user_id])).toEqual([["removed", w.ownerA.userId], ["read", admin.userId]]);
  });
});

// A46 (T2): the invite's language, and each person's devices and last active (from auth_session; never the IP or the token).
describe.skipIf(!hasDatabase)("A46: People language and devices", () => {
  let w: World;
  let sales: Member;
  let pm: Member;
  const devicesOf = (as: Member, id: string) => w.request(as, "GET", `/api/members/${id}/devices`);
  const keysDeep = (v: unknown): string[] => (v && typeof v === "object" ? Object.entries(v).flatMap(([k, x]) => [k, ...keysDeep(x)]) : []);

  beforeAll(async () => {
    w = await createWorld();
    sales = await w.addMember(w.companyA, "estimator", "sales@a46dev.test");
    pm = await w.addMember(w.companyA, "project_manager", "pm@a46dev.test");
  }, 180_000);
  afterAll(async () => {
    await w?.close();
  });

  it("saves the invite's language (en by default) and refuses any other with 400", async () => {
    const langOf = async (id: string) => (await w.pool.query<{ language: string }>("select language from membership where id = $1", [id])).rows[0]!.language;
    const es = await w.request(w.ownerA, "POST", "/api/members", { role: "crew", email: "es@a46dev.test", name: "Es", language: "es" });
    expect(es.status).toBe(201);
    expect(await langOf(es.body.member.id)).toBe("es");
    const def = await w.request(w.ownerA, "POST", "/api/members", { role: "crew", email: "en@a46dev.test", name: "En" });
    expect(def.status).toBe(201);
    expect(await langOf(def.body.member.id)).toBe("en");
    for (const language of ["fr", "", 5]) {
      expect((await w.request(w.ownerA, "POST", "/api/members", { role: "crew", email: "bad@a46dev.test", name: "Bad", language })).status, String(language)).toBe(400);
    }
  });

  it("gives a person their own devices and last active, and the Owner anyone's, without an IP or a token", async () => {
    const mine = await devicesOf(sales, sales.membershipId);
    expect(mine.status, JSON.stringify(mine.body)).toBe(200);
    expect(mine.body.devices.length).toBeGreaterThan(0);
    expect(Number.isNaN(Date.parse(mine.body.lastActive))).toBe(false);
    for (const d of mine.body.devices) {
      expect(Object.keys(d).sort()).toEqual(["label", "lastSeen"]);
      expect(typeof d.label).toBe("string");
    }
    const seen = await devicesOf(w.ownerA, sales.membershipId);
    expect(seen.status).toBe(200);
    expect(seen.body.devices.length).toBe(mine.body.devices.length);
    for (const body of [mine.body, seen.body]) expect(keysDeep(body).filter((k) => /ip|token|agent|cookie/i.test(k))).toEqual([]);
  });

  it("refuses another person's devices to Sales and the Project manager, and 404s an unknown member", async () => {
    expect((await devicesOf(sales, pm.membershipId)).status).toBe(403);
    expect((await devicesOf(pm, sales.membershipId)).status).toBe(403);
    expect((await devicesOf(w.ownerA, "00000000-0000-4000-8000-000000000000")).status).toBe(404);
  });

  it("ends the removed person's sessions: the old cookie gets 401 and the devices list is empty", async () => {
    const gone = await w.addMember(w.companyA, "estimator", "gone@a46dev.test");
    expect((await w.request(gone, "GET", "/api/me")).status).toBe(200);
    expect((await devicesOf(w.ownerA, gone.membershipId)).body.devices.length).toBeGreaterThan(0);
    expect((await w.request(w.ownerA, "DELETE", `/api/members/${gone.membershipId}`)).status).toBe(200);
    expect((await w.request(gone, "GET", "/api/me")).status).toBe(401);
    const after = await devicesOf(w.ownerA, gone.membershipId);
    expect(after.status).toBe(200);
    expect(after.body).toEqual({ lastActive: null, devices: [] });
  });
});

// A46 (T3): a Sales person's Commission section on the People page. One row per job; no payment amount, received amount, clearing date,
// cost or profit; no company total. Seen by the Owner, an Admin and that person only.
describe.skipIf(!hasDatabase)("A46: People commission section", () => {
  let w: World;
  let sales: Member;
  let sales2: Member;
  let admin: Member;
  let pm: Member;
  let gc: Member;
  let job1: string;
  let job2: string;
  let job4: string;
  let job5: string;
  const get = (as: Member, m: Member) => w.request(as, "GET", `/api/members/${m.membershipId}/commission`);
  const keysDeep = (v: unknown): string[] => (v && typeof v === "object" ? Object.entries(v).flatMap(([k, x]) => [k, ...keysDeep(x)]) : []);

  beforeAll(async () => {
    w = await createWorld();
    sales = await w.addMember(w.companyA, "estimator", "sales@a46com.test");
    sales2 = await w.addMember(w.companyA, "estimator", "sales2@a46com.test");
    admin = await w.addMember(w.companyA, "owner_admin", "admin@a46com.test");
    pm = await w.addMember(w.companyA, "project_manager", "pm@a46com.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc@a46com.test");
    job1 = (await newProject(w, w.ownerA, "101 Synthetic Way")).projectId;
    job2 = (await newProject(w, w.ownerA, "202 Synthetic Way")).projectId;
    const job3 = (await newProject(w, w.ownerA, "303 Synthetic Way")).projectId;
    job4 = (await newProject(w, w.ownerA, "404 Synthetic Way")).projectId;
    job5 = (await newProject(w, w.ownerA, "505 Synthetic Way")).projectId;
    // Lines are seeded directly (one client, so the checks that need real payment events are off for these inserts only).
    const c = await w.pool.connect();
    try {
      await c.query("set session_replication_role = replica");
      const line = (project: string, who: Member, kind: string, amount: number | null, extra: { rate?: number | null; reverses?: boolean; lead?: string } = {}) =>
        c.query(
          `insert into commission_line (company_id, project_id, person_id, kind, payment_event_id, reverses_line_id, lead_type, rate_pct, payment_cents, profit_source,
                                        amount_cents, unknown_reason, created_by)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'estimate', $10, $11, $12)`,
          [
            w.companyA, project, who.userId, kind, kind === "closeout_adjustment" ? null : randomUUID(), extra.reverses ? randomUUID() : null, extra.lead ?? "company",
            extra.rate === undefined ? 120000 : extra.rate, kind === "closeout_adjustment" ? null : 100000, amount, amount === null ? "this job's costs are not complete" : null, w.ownerA.userId,
          ],
        );
      await line(job1, sales, "payment", 14400);
      await line(job1, sales, "payment", 2000);
      await line(job1, sales, "reversal", -500, { reverses: true });
      await line(job2, sales, "payment", 7000);
      await line(job2, sales, "payment", null);
      await line(job3, sales2, "payment", 99900);
      // A payment of 100.00, its reversal and a negative closeout adjustment (no rate on it): the job shows 0.00, never -50.00.
      await line(job4, sales, "payment", 10000);
      await line(job4, sales, "reversal", -10000, { reverses: true });
      await line(job4, sales, "closeout_adjustment", -5000, { rate: null });
      // A later adjustment line without a rate does not blank the rate or the lead type of the line that has one.
      await line(job5, sales, "payment", 12000, { rate: 100000, lead: "found" });
      await line(job5, sales, "closeout_adjustment", 300, { rate: null, lead: "company" });
    } finally {
      await c.query("set session_replication_role = default");
      c.release();
    }
  }, 180_000);
  afterAll(async () => {
    await w?.close();
  });

  it("gives Sales their own rows and the Owner or an Admin anyone's, one row per job, with the line count and the summed amount", async () => {
    for (const as of [sales, w.ownerA, admin]) {
      const r = await get(as, sales);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      const rows = r.body.commission as Array<{ job: { id: string; jobNumber: number; addressLine: string }; leadType: string; rate: string; lineCount: number; amount: { known: boolean; dollars?: string; text?: string } }>;
      expect(rows.map((x) => x.job.id).sort()).toEqual([job1, job2, job4, job5].sort());
      const one = rows.find((x) => x.job.id === job1)!;
      expect(one.job.addressLine).toBe("101 Synthetic Way");
      expect(typeof one.job.jobNumber).toBe("number");
      expect([one.leadType, one.rate, one.lineCount]).toEqual(["company", "12", 3]);
      expect(one.amount).toEqual({ known: true, dollars: "159.00" });
      // 100.00 - 100.00 - 50.00 is below nothing: the amount stops at 0.00.
      expect(rows.find((x) => x.job.id === job4)!.amount).toEqual({ known: true, dollars: "0.00" });
      const five = rows.find((x) => x.job.id === job5)!;
      expect([five.leadType, five.rate, five.lineCount, five.amount]).toEqual(["found", "10", 2, { known: true, dollars: "123.00" }]);
    }
  });

  it("shows an amount as unknown, never zero, when any of the job's lines is unknown", async () => {
    const rows = (await get(sales, sales)).body.commission as Array<{ job: { id: string }; lineCount: number; amount: { known: boolean; dollars?: string; text?: string } }>;
    const two = rows.find((x) => x.job.id === job2)!;
    expect(two.lineCount).toBe(2);
    expect(two.amount.known).toBe(false);
    expect(two.amount.dollars).toBeUndefined();
    expect(two.amount.text).toMatch(/^unknown/);
  });

  it("refuses another Sales person, the Project manager, the General contractor and Crew, and 404s a target who is not Sales", async () => {
    for (const as of [sales2, pm, gc, w.crewA]) expect((await get(as, sales)).status, as.email).toBe(403);
    expect((await get(sales2, sales2)).status).toBe(200);
    expect((await get(w.ownerA, pm)).status).toBe(404);
    expect((await get(pm, pm)).status).toBe(403);
    expect((await w.request(w.ownerA, "GET", "/api/members/00000000-0000-4000-8000-000000000000/commission")).status).toBe(404);
  });

  it("holds no payment, received, clearing, cost, profit or company-total key", async () => {
    for (const as of [sales, w.ownerA]) {
      const r = await get(as, sales);
      expect(keysDeep(r.body).filter((k) => /payment|received|clear|cost|profit|total/i.test(k))).toEqual([]);
    }
  });
});
