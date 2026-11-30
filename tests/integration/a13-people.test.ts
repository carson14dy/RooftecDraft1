import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { withTenant } from "../../server/db";
import { readViewer } from "../../server/viewer";
import { createWorld, hasDatabase, type World } from "./helpers";

// A13 (plan 4.1, Stage 3; rows W39 and W57; 1.4j): names, people, companies and teams. The signed-in person (/api/me and the
// office layout's viewer), the person's own companies (a member sees only their own), rename and add with the design's
// 60-character rule, who may rename or add (Owner/Admin only), the team table and the language column. Synthetic data only.
describe.skipIf(!hasDatabase)("A13: names, people, companies and teams", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld();
  }, 120_000);
  afterAll(async () => {
    await w?.close();
  });

  const headers = (cookie: string) => new Headers({ cookie });
  const names = (body: { companies: { name: string }[] }) => body.companies.map((c) => c.name).sort();
  const tenantA = (member: { userId: string }) => ({ companyId: w.companyA, userId: member.userId });

  describe("the person (/api/me and the viewer)", () => {
    it("names the signed-in person: id, name, role label, company, team and language", async () => {
      const cases = [
        [w.ownerA, "owner_admin", "Owner", "Company A Roofing"],
        [w.estimatorA, "estimator", "Estimator", "Company A Roofing"],
        [w.crewA, "crew", "Crew", "Company A Roofing"],
        [w.ownerB, "owner_admin", "Owner", "Company B Roofing"],
      ] as const;
      for (const [m, role, label, company] of cases) {
        const r = await w.request(m, "GET", "/api/me");
        expect(r.status, m.email).toBe(200);
        expect(r.body, m.email).toMatchObject({
          id: m.membershipId,
          userId: m.userId,
          name: m.email.split("@")[0],
          role,
          roleLabel: label,
          companyName: company,
          teamName: "Team 1",
          language: "en",
        });
      }
      expect((await w.request(null, "GET", "/api/me")).status).toBe(401);
    });

    it("the viewer the office layout reads has the same person, the companies and the teams, in one tenant transaction", async () => {
      let connects = 0;
      const connect = w.requests.connect.bind(w.requests) as (...a: unknown[]) => unknown;
      (w.requests as unknown as { connect: unknown }).connect = (...a: unknown[]) => {
        connects++;
        return connect(...a);
      };
      try {
        const v = await readViewer(w.auth, w.requests, headers(w.ownerA.cookie));
        expect(connects).toBe(1);
        expect(v).toMatchObject({
          userId: w.ownerA.userId,
          id: w.ownerA.membershipId,
          name: "owner-a",
          role: "owner_admin",
          language: "en",
          companyId: w.companyA,
          companyName: "Company A Roofing",
          teamName: "Team 1",
          companies: [{ id: w.companyA, name: "Company A Roofing", current: true }],
          teams: [{ name: "Team 1", current: true }],
        });
      } finally {
        (w.requests as unknown as { connect: unknown }).connect = connect;
      }
    });

    it("the language is English until set, is stored on the membership and comes back through /api/me; only English and Spanish are allowed", async () => {
      expect((await w.pool.query("select language from membership where id = $1", [w.crewA.membershipId])).rows[0].language).toBe("en");
      await w.pool.query("update membership set language = 'es' where id = $1", [w.crewA.membershipId]);
      expect((await w.request(w.crewA, "GET", "/api/me")).body.language).toBe("es");
      expect((await w.request(w.estimatorA, "GET", "/api/me")).body.language).toBe("en");
      await expect(w.pool.query("update membership set language = 'fr' where id = $1", [w.crewA.membershipId])).rejects.toMatchObject({ code: "23514" });
      await w.pool.query("update membership set language = 'en' where id = $1", [w.crewA.membershipId]);
    });
  });

  describe("companies", () => {
    it("a member sees only their own companies", async () => {
      for (const m of [w.ownerA, w.estimatorA, w.crewA]) {
        const r = await w.request(m, "GET", "/api/companies");
        expect(r.status).toBe(200);
        expect(r.body).toEqual({ current: w.companyA, companies: [{ id: w.companyA, name: "Company A Roofing", current: true }] });
      }
      const b = await w.request(w.ownerB, "GET", "/api/companies");
      expect(b.body).toEqual({ current: w.companyB, companies: [{ id: w.companyB, name: "Company B Roofing", current: true }] });
      expect((await w.request(null, "GET", "/api/companies")).status).toBe(401);
      // The database function itself answers the person's own live memberships only.
      const mine = await withTenant(w.requests, tenantA(w.ownerA), (c) => c.query("select id from my_companies()"));
      expect(mine.rows.map((r) => r.id)).toEqual([w.companyA]);
    });

    it("a revoked membership leaves the list", async () => {
      const extra = await w.pool.query<{ id: string }>("insert into company (name) values ('Revoked Co') returning id");
      const co = extra.rows[0]!.id;
      const m = await w.pool.query<{ id: string }>("insert into membership (company_id, user_id, role) values ($1, $2, 'estimator') returning id", [co, w.estimatorA.userId]);
      expect(names((await w.request(w.estimatorA, "GET", "/api/companies")).body)).toEqual(["Company A Roofing", "Revoked Co"]);
      await w.pool.query("update membership set revoked_at = now() where id = $1", [m.rows[0]!.id]);
      expect(names((await w.request(w.estimatorA, "GET", "/api/companies")).body)).toEqual(["Company A Roofing"]);
    });

    it("rename: the Owner/Admin renames the current company; the revision is quoted; the audit trail names who", async () => {
      const me = (await w.request(w.ownerA, "GET", "/api/company")).body;
      const renamed = await w.request(w.ownerA, "PATCH", `/api/companies/${w.companyA}`, { name: "  Company A Roofing & Sons  ", revision: me.revision });
      expect(renamed.status).toBe(200);
      expect(renamed.body).toMatchObject({ id: w.companyA, name: "Company A Roofing & Sons", revision: me.revision + 1 });
      expect((await w.request(w.ownerA, "GET", "/api/me")).body.companyName).toBe("Company A Roofing & Sons");
      const audit = await w.pool.query("select actor_user_id, action from audit_event where table_name = 'company' and record_id = $1 order by id desc limit 1", [w.companyA]);
      expect(audit.rows[0]).toMatchObject({ actor_user_id: w.ownerA.userId, action: "update" });
      // A stale revision is 409, and nothing changes.
      const stale = await w.request(w.ownerA, "PATCH", `/api/companies/${w.companyA}`, { name: "Stale", revision: me.revision });
      expect(stale.status).toBe(409);
      // Back to the seed name, for the tests below.
      const now = (await w.request(w.ownerA, "GET", "/api/company")).body;
      expect((await w.request(w.ownerA, "PATCH", `/api/companies/${w.companyA}`, { name: "Company A Roofing", revision: now.revision })).status).toBe(200);
    });

    it("rename: the design's 60-character rule, an empty name and a name another company of the person has", async () => {
      const rev = async () => (await w.request(w.ownerA, "GET", "/api/company")).body.revision as number;
      const sixty = "A".repeat(60);
      const over = await w.request(w.ownerA, "PATCH", `/api/companies/${w.companyA}`, { name: sixty + "B", revision: await rev() });
      expect(over.status).toBe(400);
      expect(over.body.message).toBe("A company name is 60 characters or fewer.");
      for (const bad of ["", "   ", undefined, 7, "Tab\there"]) {
        const r = await w.request(w.ownerA, "PATCH", `/api/companies/${w.companyA}`, { name: bad, revision: await rev() });
        expect(r.status, String(bad)).toBe(400);
      }
      const ok = await w.request(w.ownerA, "PATCH", `/api/companies/${w.companyA}`, { name: sixty, revision: await rev() });
      expect(ok.status).toBe(200);
      expect(ok.body.name).toHaveLength(60);
      // The old S49 route carries the same rule.
      expect((await w.request(w.ownerA, "PATCH", "/api/company", { name: sixty + "B", revision: await rev() })).status).toBe(400);
      expect((await w.request(w.ownerA, "PATCH", `/api/companies/${w.companyA}`, { name: "Company A Roofing", revision: await rev() })).status).toBe(200);
    });

    it("who may rename or add: the Owner/Admin only; Estimator and Crew get 403, signed out 401", async () => {
      const rev = (await w.request(w.ownerA, "GET", "/api/company")).body.revision;
      for (const m of [w.estimatorA, w.crewA]) {
        expect((await w.request(m, "PATCH", `/api/companies/${w.companyA}`, { name: "Nope", revision: rev })).status, m.email).toBe(403);
        expect((await w.request(m, "POST", "/api/companies", { name: "Nope Co" })).status, m.email).toBe(403);
        expect((await w.request(m, "POST", "/api/teams", { name: "Nope Team" })).status, m.email).toBe(403);
      }
      expect((await w.request(null, "PATCH", `/api/companies/${w.companyA}`, { name: "Nope", revision: rev })).status).toBe(401);
      expect((await w.request(null, "POST", "/api/companies", { name: "Nope Co" })).status).toBe(401);
      // At the database too: request SQL as an Estimator cannot add a company, a team or rename one.
      await expect(withTenant(w.requests, tenantA(w.estimatorA), (c) => c.query("select add_company('Sneaky Co')"))).rejects.toMatchObject({ code: "42501" });
      await expect(withTenant(w.requests, tenantA(w.estimatorA), (c) => c.query("insert into team (company_id, name) values (app_company_id(), 'Sneaky')"))).rejects.toMatchObject({ code: "42501" });
      await expect(withTenant(w.requests, tenantA(w.crewA), (c) => c.query("update team set name = 'Sneaky'"))).rejects.toMatchObject({ code: "42501" });
      expect((await w.pool.query("select count(*)::int as n from company where name in ('Nope Co', 'Sneaky Co')")).rows[0].n).toBe(0);
    });

    it("cross-company refusals: another company's id is 404 for rename and switch; its names and teams never appear", async () => {
      const revB = (await w.request(w.ownerB, "GET", "/api/company")).body.revision;
      const cross = await w.request(w.ownerA, "PATCH", `/api/companies/${w.companyB}`, { name: "Taken over", revision: revB });
      expect(cross.status).toBe(404);
      expect((await w.request(w.ownerA, "POST", `/api/companies/${w.companyB}/switch`, {})).status).toBe(404);
      expect((await w.request(w.ownerB, "POST", `/api/companies/${w.companyA}/switch`, {})).status).toBe(404);
      expect((await w.request(w.ownerA, "PATCH", "/api/companies/not-an-id", { name: "x", revision: 1 })).status).toBe(404);
      expect((await w.request(w.ownerB, "GET", "/api/company")).body.name).toBe("Company B Roofing");
      // B's own team id, used by A, is not found either.
      const teamB = (await w.request(w.ownerB, "GET", "/api/teams")).body.teams[0];
      expect((await w.request(w.ownerA, "PATCH", `/api/teams/${teamB.id}`, { name: "Mine now", revision: teamB.revision })).status).toBe(404);
      expect((await w.request(w.ownerA, "POST", `/api/teams/${teamB.id}/switch`, {})).status).toBe(404);
      expect((await w.request(w.ownerB, "GET", "/api/teams")).body.teams[0].name).toBe("Team 1");
    });

    it("add: the Owner/Admin adds a company, becomes its Owner/Admin and switches to it; it starts with Team 1 and is empty", async () => {
      const added = await w.request(w.ownerA, "POST", "/api/companies", { name: "  Second Roofing  " });
      expect(added.status).toBe(201);
      expect(added.body).toMatchObject({ name: "Second Roofing", switched: true });
      const id = added.body.id as string;
      // This session now acts for the new company.
      const me = (await w.request(w.ownerA, "GET", "/api/me")).body;
      expect(me).toMatchObject({ companyId: id, companyName: "Second Roofing", role: "owner_admin", teamName: "Team 1" });
      expect((await w.request(w.ownerA, "GET", "/api/projects")).body).toEqual([]);
      // The person's list has both, and only theirs.
      const list = (await w.request(w.ownerA, "GET", "/api/companies")).body;
      expect(names(list)).toEqual(["Company A Roofing", "Second Roofing"]);
      expect(list.current).toBe(id);
      expect(names((await w.request(w.ownerB, "GET", "/api/companies")).body)).toEqual(["Company B Roofing"]);
      // Company B's people, and A's other members, are not in the new company.
      expect((await w.pool.query("select count(*)::int as n from membership where company_id = $1", [id])).rows[0].n).toBe(1);
      // The audit trail of the new company names the actor.
      const audit = await w.pool.query("select actor_user_id from audit_event where company_id = $1 and table_name in ('company', 'membership', 'team')", [id]);
      expect(audit.rows.length).toBeGreaterThanOrEqual(3);
      expect(new Set(audit.rows.map((r) => r.actor_user_id))).toEqual(new Set([w.ownerA.userId]));
      // Switch back to the first company, then to the second again.
      expect((await w.request(w.ownerA, "POST", `/api/companies/${w.companyA}/switch`, {})).status).toBe(200);
      expect((await w.request(w.ownerA, "GET", "/api/me")).body.companyId).toBe(w.companyA);
      expect((await w.request(w.ownerA, "POST", `/api/companies/${id}/switch`, {})).status).toBe(200);
      expect((await w.request(w.ownerA, "POST", `/api/companies/${w.companyA}/switch`, {})).status).toBe(200);
    });

    it("add: the same 60-character rule, an empty name and a name the person already has (any letter case)", async () => {
      expect((await w.request(w.ownerA, "POST", "/api/companies", { name: "B".repeat(61) })).status).toBe(400);
      expect((await w.request(w.ownerA, "POST", "/api/companies", { name: "  " })).status).toBe(400);
      expect((await w.request(w.ownerA, "POST", "/api/companies", {})).status).toBe(400);
      for (const dup of ["second roofing", "COMPANY A ROOFING"]) {
        const r = await w.request(w.ownerA, "POST", "/api/companies", { name: dup });
        expect(r.status, dup).toBe(409);
        expect(r.body).toMatchObject({ error: "duplicate_name", message: "A company with that name already exists." });
      }
      // The same name in another person's companies is allowed: only the person's own are compared.
      const same = await w.request(w.ownerB, "POST", "/api/companies", { name: "Company A Roofing" });
      expect(same.status).toBe(201);
      expect(same.body.name).toBe("Company A Roofing");
      // The 60-character name goes in whole.
      const sixty = await w.request(w.ownerB, "POST", "/api/companies", { name: "C".repeat(60) });
      expect(sixty.status).toBe(201);
      expect(sixty.body.name).toHaveLength(60);
      // Put B's session back on its own company for later tests.
      expect((await w.request(w.ownerB, "POST", `/api/companies/${w.companyB}/switch`, {})).status).toBe(200);
      // A rename may not take another of the person's company names.
      const rev = (await w.request(w.ownerB, "GET", "/api/company")).body.revision;
      expect((await w.request(w.ownerB, "PATCH", `/api/companies/${w.companyB}`, { name: "c".repeat(60), revision: rev })).status).toBe(409);
    });

    it("PATCH /company checks the name only when it changes: a long legacy name and a name another company holds still save the legal fields", async () => {
      const rev = async () => (await w.request(w.ownerA, "GET", "/api/company")).body.revision as number;
      const legacy = "L".repeat(120);
      await w.pool.query("update company set name = $2 where id = $1", [w.companyA, legacy]);
      const same = await w.request(w.ownerA, "PATCH", "/api/company", { name: legacy, revision: await rev(), legalName: "Legacy Roofing LLC", laborWarrantyYears: 5 });
      expect(same.status).toBe(200);
      expect(same.body).toMatchObject({ name: legacy, legal_name: "Legacy Roofing LLC", labor_warranty_years: 5 });
      // A changed name past 60 is refused; the legacy name stays.
      const longer = await w.request(w.ownerA, "PATCH", "/api/company", { name: "M".repeat(61), revision: await rev() });
      expect(longer.status).toBe(400);
      // A duplicate held already (another of the person's companies has the same name) still saves unchanged.
      await w.pool.query("update company set name = 'Company A Roofing' where id = $1", [w.companyA]);
      const dupId = (await w.pool.query<{ id: string }>("insert into company (name) values ('Held Twice') returning id")).rows[0]!.id;
      await w.pool.query("insert into membership (company_id, user_id, role) values ($1, $2, 'owner_admin')", [dupId, w.ownerA.userId]);
      await w.pool.query("update company set name = 'company a roofing' where id = $1", [dupId]);
      const dup = await w.request(w.ownerA, "PATCH", "/api/company", { name: "Company A Roofing", revision: await rev(), legalName: "Held Roofing LLC" });
      expect(dup.status).toBe(200);
      // A changed name that repeats another company's is refused.
      expect((await w.request(w.ownerA, "PATCH", "/api/company", { name: "company a roofing", revision: await rev() })).status).toBe(409);
      await w.pool.query("update company set name = 'Company A Roofing' where id = $1", [w.companyA]);
      await w.pool.query("update membership set revoked_at = now() where company_id = $1 and user_id = $2", [dupId, w.ownerA.userId]);
    });

    it("parallel adds of one name: one 201, the rest 409; an add and a rename of one name race the same way", async () => {
      const adds = await Promise.all([1, 2, 3].map(() => w.request(w.ownerA, "POST", "/api/companies", { name: "Race Roofing" })));
      expect(adds.map((r) => r.status).sort()).toEqual([201, 409, 409]);
      expect((await w.request(w.ownerA, "POST", `/api/companies/${w.companyA}/switch`, {})).status).toBe(200);
      const rev = (await w.request(w.ownerA, "GET", "/api/company")).body.revision as number;
      const race = await Promise.all([
        w.request(w.ownerA, "PATCH", `/api/companies/${w.companyA}`, { name: "Race Rename", revision: rev }),
        w.request(w.ownerA, "POST", "/api/companies", { name: "race rename" }),
      ]);
      expect(race.filter((r) => r.status === 409)).toHaveLength(1);
      expect(race.filter((r) => r.status === 200 || r.status === 201)).toHaveLength(1);
      expect((await w.request(w.ownerA, "POST", `/api/companies/${w.companyA}/switch`, {})).status).toBe(200);
      const now = (await w.request(w.ownerA, "GET", "/api/company")).body;
      expect((await w.request(w.ownerA, "PATCH", `/api/companies/${w.companyA}`, { name: "Company A Roofing", revision: now.revision })).status).toBe(200);
    });
  });

  describe("teams", () => {
    it("every company starts with Team 1, and a member sees only their company's teams", async () => {
      const a = await w.request(w.estimatorA, "GET", "/api/teams");
      expect(a.status).toBe(200);
      expect(a.body.teams.map((t: { name: string }) => t.name)).toEqual(["Team 1"]);
      expect(a.body.teams[0].current).toBe(true);
      expect((await w.request(null, "GET", "/api/teams")).status).toBe(401);
      const seen = await withTenant(w.requests, tenantA(w.ownerA), (c) => c.query("select company_id from team"));
      expect(new Set(seen.rows.map((r) => r.company_id))).toEqual(new Set([w.companyA]));
    });

    it("add, rename and switch: Owner/Admin only, 60 characters, no repeat of a name; the person's team follows", async () => {
      const added = await w.request(w.ownerA, "POST", "/api/teams", { name: "Crew Two · North" });
      expect(added.status).toBe(201);
      expect(added.body).toMatchObject({ name: "Crew Two · North", current: true });
      expect((await w.request(w.ownerA, "GET", "/api/me")).body.teamName).toBe("Crew Two · North");
      expect((await w.request(w.estimatorA, "GET", "/api/me")).body.teamName).toBe("Team 1");
      const dup = await w.request(w.ownerA, "POST", "/api/teams", { name: "crew two · NORTH" });
      expect(dup.status).toBe(409);
      expect(dup.body).toMatchObject({ error: "duplicate_name", message: "A team with that name already exists." });
      expect((await w.request(w.ownerA, "POST", "/api/teams", { name: "T".repeat(61) })).status).toBe(400);
      expect((await w.request(w.ownerA, "POST", "/api/teams", { name: " " })).status).toBe(400);
      const id = added.body.id as string;
      const renamed = await w.request(w.ownerA, "PATCH", `/api/teams/${id}`, { name: "T".repeat(60), revision: added.body.revision });
      expect(renamed.status).toBe(200);
      expect(renamed.body.revision).toBe(added.body.revision + 1);
      expect((await w.request(w.ownerA, "PATCH", `/api/teams/${id}`, { name: "Late", revision: added.body.revision })).status).toBe(409);
      expect((await w.request(w.estimatorA, "PATCH", `/api/teams/${id}`, { name: "Mine", revision: renamed.body.revision })).status).toBe(403);
      expect((await w.request(w.crewA, "POST", `/api/teams/${id}/switch`, {})).status).toBe(403);
      const first = (await w.request(w.ownerA, "GET", "/api/teams")).body.teams.find((t: { name: string }) => t.name === "Team 1");
      expect((await w.request(w.ownerA, "POST", `/api/teams/${first.id}/switch`, {})).status).toBe(200);
      expect((await w.request(w.ownerA, "GET", "/api/me")).body.teamName).toBe("Team 1");
      const audit = await w.pool.query("select action from audit_event where table_name = 'team' and record_id = $1 order by id", [id]);
      expect(audit.rows.map((r) => r.action)).toEqual(["insert", "update"]);
    });
  });
});
