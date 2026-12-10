import { ACCESS_AREAS, areaCell, cellLevel, FIXED_LOCKS, MEMBER_ROLES, STORE_RULES, storeAllows } from "@rooftec/domain";
import { strFromU8, unzipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AREA_ACTIONS, LOCKED_ACTIONS, type Role } from "../../server/authorize";
import { attemptWithMessage, approvedProject, prepareAgreement, queue, seedContact } from "./agreement-helpers";
import { buildRoof, type Member, type World } from "./helpers";
import { type ExecutedAt, executedAt, paymentApiWorld, today } from "./payment-api-helpers";
import { asMember } from "./payment-sql-helpers";
import { approve, approved, CASH, key, oneSection, prepared } from "./quote-helpers";
import { preparedChange } from "./t15-api-helpers";
import { hasDatabase } from "./helpers";

// A14 (plan 1.4a, 1.4b; rounds 6 to 27): the General contractor, Project manager, Admin and Sales seats on the server, the fixed locks, the
// permission store and the database checks behind them. Every value is synthetic. Seats on the full test seed: Jaran (General contractor),
// Gabe and Eli (Sales), Allen (Project manager), no Admin until a test makes one.

describe.skipIf(!hasDatabase)("A14: roles and the permission store", () => {
  let w: World;
  let jaran: Member;
  let gabe: Member;
  let eli: Member;
  let allen: Member;
  let exec: ExecutedAt;
  const get = (m: Member | null, path: string) => w.request(m, "GET", path);
  const post = (m: Member | null, path: string, body?: unknown) => w.request(m, "POST", path, body);
  const membershipId = async (m: Member) => m.membershipId;
  const members = async () => (await get(w.ownerA, "/api/members")).body as Array<{ id: string; user_id: string; role: string; revision: number }>;
  const setRole = async (as: Member, target: Member, role: string, grants: Record<string, boolean> = {}) => {
    const row = (await members()).find((m) => m.user_id === target.userId)!;
    return w.request(as, "PATCH", `/api/members/${row.id}`, { role, revision: row.revision, ...grants });
  };
  const ZERO = "00000000-0000-4000-8000-000000000000";

  beforeAll(async () => {
    w = await paymentApiWorld("a14roles");
    jaran = await w.addMember(w.companyA, "general_contractor", "jaran@company-a.test");
    gabe = await w.addMember(w.companyA, "estimator", "gabe@company-a.test");
    eli = await w.addMember(w.companyA, "estimator", "eli@company-a.test");
    allen = await w.addMember(w.companyA, "project_manager", "allen@company-a.test");
    exec = await executedAt(w, "10000.00");
    // A15: Sales read a job's amounts only on a job they sold; the matrix probes below read this job as Gabe.
    await w.pool.query("update project set sold_by = $2 where id = $1", [exec.projectId, gabe.userId]);
  }, 180_000);
  afterAll(async () => {
    await w?.close();
  });

  describe("the seats", () => {
    it("names each person's role: Jaran General contractor, Gabe and Eli Sales, Allen Project manager, Carson the Owner, and no Admin", async () => {
      const cases: Array<[Member, string, string]> = [
        [jaran, "general_contractor", "General contractor"],
        [gabe, "estimator", "Sales"],
        [eli, "estimator", "Sales"],
        [allen, "project_manager", "Project manager"],
        [w.ownerA, "owner_admin", "Owner"],
      ];
      for (const [m, role, label] of cases) {
        const r = await get(m, "/api/me");
        expect(r.status, m.email).toBe(200);
        expect(r.body, m.email).toMatchObject({ role, roleLabel: label });
      }
      const owners = (await w.pool.query<{ n: string }>("select count(*) as n from membership where company_id = $1 and role = 'owner_admin' and is_owner and revoked_at is null", [w.companyA])).rows[0]!.n;
      const admins = (await w.pool.query<{ n: string }>("select count(*) as n from membership where company_id = $1 and role = 'owner_admin' and not is_owner and revoked_at is null", [w.companyA])).rows[0]!.n;
      expect([owners, admins]).toEqual(["1", "0"]);
    });

    it("keeps the grants to the roles that can hold them", async () => {
      expect((await setRole(w.ownerA, allen, "project_manager", { internalCostGrant: true })).status).toBe(200);
      expect((await setRole(w.ownerA, allen, "project_manager", { readinessGrant: true })).status).toBe(400);
      expect((await setRole(w.ownerA, jaran, "general_contractor", { internalCostGrant: true })).status).toBe(400);
      expect((await setRole(w.ownerA, w.crewA, "crew", { historyConfirmGrant: true })).status).toBe(400);
      expect((await setRole(w.ownerA, allen, "project_manager")).status).toBe(200);
    });
  });

  describe("the Owner, the Admin and role changes", () => {
    it("lets only the Owner make or remove an Admin, and nobody change the Owner's own role", async () => {
      const made = await post(w.ownerA, "/api/members", { role: "owner_admin", email: "admin@company-a.test", name: "Pat Admin" });
      expect(made.status, JSON.stringify(made.body)).toBe(201);
      const admin = await w.addMember(w.companyA, "owner_admin", "admin2@company-a.test").catch(() => null);
      // The Owner's marker is the oldest Owner/Admin; the new Admin carries none.
      const rows = (await w.pool.query<{ role: string; is_owner: boolean }>("select role, is_owner from membership where company_id = $1 and role = 'owner_admin' order by created_at", [w.companyA])).rows;
      expect(rows[0]!.is_owner).toBe(true);
      expect(rows.slice(1).every((r) => !r.is_owner)).toBe(true);
      expect(admin).not.toBeNull();
      const adminMember = admin!;
      // An Admin may change a role, but never make another Admin, never remove one, and never touch the Owner.
      expect((await setRole(adminMember, gabe, "project_manager")).status).toBe(200);
      expect((await setRole(adminMember, gabe, "estimator")).status).toBe(200);
      expect((await setRole(adminMember, gabe, "owner_admin")).status).toBe(403);
      expect((await post(adminMember, "/api/members", { role: "owner_admin", email: "third@company-a.test", name: "Third" })).status).toBe(403);
      expect((await setRole(adminMember, w.ownerA, "project_manager")).status).toBe(403);
      const ownerRow = (await members()).find((m) => m.user_id === w.ownerA.userId)!;
      expect((await w.request(adminMember, "DELETE", `/api/members/${ownerRow.id}`)).status).toBe(403);
      // Nobody, the Owner included, changes the Owner's role or removes the Owner.
      expect((await setRole(w.ownerA, w.ownerA, "project_manager")).status).toBe(403);
      expect((await w.request(w.ownerA, "DELETE", `/api/members/${ownerRow.id}`)).status).toBe(403);
      // The Owner removes an Admin; an Admin cannot remove an Admin.
      const adminRow = (await members()).find((m) => m.user_id === adminMember.userId)!;
      const third = await w.addMember(w.companyA, "owner_admin", "admin3@company-a.test").catch(() => null);
      expect(third).not.toBeNull();
      expect((await w.request(adminMember, "DELETE", `/api/members/${(await members()).find((m) => m.user_id === third!.userId)!.id}`)).status).toBe(403);
      expect((await setRole(w.ownerA, adminMember, "estimator")).status).toBe(200);
      expect(adminRow.id).toBeTruthy();
      // A role change applies at the person's next action (FX02): the former Admin cannot invite any more.
      expect((await post(adminMember, "/api/members", { role: "crew", email: "x@company-a.test", name: "X" })).status).toBe(403);
      // Put the seat back so the later tests start with no Admin.
      await w.pool.query("update membership set revoked_at = now() where company_id = $1 and role = 'owner_admin' and not is_owner", [w.companyA]);
    });
  });

  describe("approval and hand-over of a quote version", () => {
    it("lets the Owner, an Admin and a Project manager approve a quote version, and nobody else; the record names the preparer and the approver", async () => {
      const own = await buildRoof(w, allen, "1 Allen Quote Way", oneSection("2200", "6.00"), allen);
      const mine = await prepared(w, allen, own.projectId, { pricing: CASH });
      // Sales, the General contractor and Crew are refused, in the route and in the database.
      for (const m of [gabe, jaran, w.crewA, w.estimatorA]) {
        const r = await approve(w, m, mine.version.id);
        expect(r.status, m.email).toBe(403);
        const db = await asMember(w, m, (c) => attemptWithMessage(c, "update estimate_version set state = 'approved' where id = $1", [mine.version.id]));
        expect(db, m.email).toMatch(/^42501/);
      }
      const ok = await approved(w, allen, mine.version.id);
      expect(ok.documentSha256).toMatch(/^[0-9a-f]{64}$/);
      const detail = await get(w.ownerA, `/api/quote-versions/${mine.version.id}`);
      const { prepared: by, approved: at } = detail.body.version;
      expect(by.name ?? by.by).toBeTruthy();
      expect(at.name ?? at.by).toBe(by.name ?? by.by);
      const row = (await w.pool.query<{ prepared_by: string; approved_by: string }>("select prepared_by, approved_by from estimate_version where id = $1", [mine.version.id])).rows[0]!;
      expect(row.approved_by).toBe(allen.userId);
      expect(row.prepared_by).toBe(allen.userId);
      // A version Sales prepared is approved by the Project manager, and then the Owner may approve another.
      await w.pool.query("update project set sold_by = $2 where id = $1", [own.projectId, gabe.userId]);
      const theirs = await prepared(w, gabe, own.projectId, { pricing: CASH });
      expect((await approve(w, allen, theirs.version.id)).status).toBe(200);
      const owners = await prepared(w, gabe, own.projectId, { pricing: CASH });
      expect((await approve(w, w.ownerA, owners.version.id)).status).toBe(200);
    });

    it("returns by the Project manager, voids by the Owner or an Admin only, in the route and the database", async () => {
      const built = await buildRoof(w, gabe, "2 Gabe Quote Way", oneSection("2200", "6.00"), allen);
      const v = await prepared(w, gabe, built.projectId, { pricing: CASH });
      expect((await post(allen, `/api/quote-versions/${v.version.id}/void`, { revision: v.version.revision, reason: "x" })).status).toBe(403);
      expect(await asMember(w, allen, (c) => attemptWithMessage(c, "update estimate_version set state = 'voided', state_reason = 'x' where id = $1", [v.version.id]))).toMatch(/^42501/);
      expect(await asMember(w, gabe, (c) => attemptWithMessage(c, "update estimate_version set state = 'returned', state_reason = 'x' where id = $1", [v.version.id]))).toMatch(/^42501/);
      const returned = await post(allen, `/api/quote-versions/${v.version.id}/return`, { revision: v.version.revision, reason: "Synthetic: re-measure the garage" });
      expect(returned.status, JSON.stringify(returned.body)).toBe(200);
      const w2 = await prepared(w, gabe, built.projectId, { pricing: CASH });
      expect((await post(w.ownerA, `/api/quote-versions/${w2.version.id}/void`, { revision: w2.version.revision, reason: "Synthetic: voided by the Owner" })).status).toBe(200);
    });

    it("approves a change-order version by the Owner or an Admin only, in the route and the database", async () => {
      const change = await preparedChange(w, w.ownerA, exec.projectId, { total: "11200.00" });
      const read = await get(w.ownerA, `/api/quote-versions/${change.version.id}`);
      const body = { revision: read.body.version.revision, snapshotSha256: read.body.hashes.snapshotSha256 };
      for (const m of [allen, gabe, jaran]) {
        expect((await post(m, `/api/quote-versions/${change.version.id}/approve`, body)).status, m.email).toBe(403);
        expect(await asMember(w, m, (c) => attemptWithMessage(c, "update estimate_version set state = 'approved' where id = $1", [change.version.id])), m.email).toMatch(/^42501/);
      }
      expect((await post(allen, `/api/quote-versions/${change.version.id}/return`, { revision: body.revision, reason: "x" })).status).toBe(403);
      expect((await post(w.ownerA, `/api/quote-versions/${change.version.id}/approve`, body)).status).toBe(200);
    });

    it("lets Sales and the Project manager hand over an approved quote and refuses any other version, in the route and the database", async () => {
      const p = await approvedProject(w, false);
      const draftBuilt = await buildRoof(w, gabe, "3 Draft Way", oneSection("2200", "6.00"), allen);
      const draft = await prepared(w, gabe, draftBuilt.projectId, { pricing: CASH });
      const contact = await seedContact(w, w.companyA, draftBuilt.projectId, "Pat Draft", "owner");
      const handover = (m: Member, versionId: string, projectContactId: string, purpose = "quote") =>
        post(m, "/api/deliveries", { idempotencyKey: key("hand"), purpose, versionId, mode: "manual", recipients: [{ projectContactId, channel: "in_person" }] });
      for (const m of [gabe, eli, allen]) {
        await w.pool.query("update project set sold_by = $2 where id = $1", [p.projectId, m.userId]); // A15: Sales hand over a job they sold
        const ok = await handover(m, p.versionId, p.owner.projectContactId);
        expect(ok.status, `${m.email} ${JSON.stringify(ok.body)}`).toBe(201);
      }
      // Not approved: refused in the route, and in the database by a direct insert.
      const refused = await handover(gabe, draft.version.id, contact.projectContactId);
      expect(refused.status, JSON.stringify(refused.body)).toBe(409);
      const raw = (purpose: string, versionId: string, projectId: string, pc: string) =>
        `insert into delivery (company_id, project_id, version_id, purpose, channel, capability_mode, project_contact_id, recipient_snapshot, files, status, idempotency_key, request_sha256)
         values (app_company_id(), '${projectId}', '${versionId}', '${purpose}', 'in_person', 'manual', '${pc}', '-', '[]', 'queued', '${key("raw")}', '${"0".repeat(64)}')`;
      expect(await asMember(w, gabe, (c) => attemptWithMessage(c, raw("quote", draft.version.id, draftBuilt.projectId, contact.projectContactId)))).toMatch(/^RT409: version_closed/);
      await w.pool.query("update project set sold_by = $2 where id = $1", [p.projectId, gabe.userId]); // A15: his job again
      // The General contractor and Crew hand over nothing; Sales hand over no invoice, receipt or change order.
      expect((await handover(jaran, p.versionId, p.owner.projectContactId)).status).toBe(403);
      expect((await handover(w.crewA, p.versionId, p.owner.projectContactId)).status).toBe(403);
      expect((await handover(gabe, p.versionId, p.owner.projectContactId, "invoice")).status).toBe(403);
      expect(await asMember(w, jaran, (c) => attemptWithMessage(c, raw("quote", p.versionId, p.projectId, p.owner.projectContactId)))).toMatch(/^42501: only an active Owner\/Admin queues a delivery/);
      expect(await asMember(w, gabe, (c) => attemptWithMessage(c, raw("invoice", p.versionId, p.projectId, p.owner.projectContactId)))).toMatch(/^42501: only an active Owner\/Admin queues a delivery/);
      // The same insert for an approved quote reaches the later checks: the role and the version are not what stops it.
      expect(await asMember(w, gabe, (c) => attemptWithMessage(c, raw("quote", p.versionId, p.projectId, p.owner.projectContactId)))).not.toMatch(/queues a delivery|version_closed/);
    });
  });

  describe("the General contractor's work and the locks around it", () => {
    it("reads and writes Materials, costs, the schedule, the permit, the punch list and a crew's rate override", async () => {
      const mat = await get(jaran, `/api/projects/${exec.projectId}/materials`);
      expect(mat.status, JSON.stringify(mat.body)).toBe(200);
      // A35: the Costs tab for him: direct, recorded and the permit fee, and still no contract, profit or margin.
      expect(mat.body.jobCosts).toBeDefined();
      expect(Object.keys(mat.body.jobCosts).sort()).toEqual(expect.arrayContaining(["direct", "recorded"]));
      expect(mat.body.jobCosts.contract).toBeUndefined();
      expect(mat.body.jobCosts.profit).toBeUndefined();
      expect((await get(gabe, `/api/projects/${exec.projectId}/materials`)).body.orders.every((o: { lines: Array<Record<string, unknown>> }) => o.lines.every((l) => !("unitPrice" in l)))).toBe(true);
      const sup = await post(jaran, "/api/suppliers", { idempotencyKey: key("sup"), name: "Synthetic Yard", kind: "other" });
      expect(sup.status, JSON.stringify(sup.body)).toBe(201);
      expect((await get(jaran, "/api/suppliers")).status).toBe(200);
      expect((await get(gabe, "/api/suppliers")).status).toBe(403);
      const cost = await post(jaran, `/api/projects/${exec.projectId}/cost-entries`, { idempotencyKey: key("cost"), lineKey: "materials", state: "estimated", amount: "50.00" });
      expect(cost.status, JSON.stringify(cost.body)).toBe(201);
      expect((await post(allen, `/api/projects/${exec.projectId}/cost-entries`, { idempotencyKey: key("cost"), lineKey: "materials", state: "estimated", amount: "50.00" })).status).toBe(403);
      const permit = (m: Member, body: Record<string, unknown>) => post(m, `/api/projects/${exec.projectId}/permits`, { idempotencyKey: key("permit"), expectedCurrentPermitId: null, ...body });
      const first = await permit(jaran, { permitRequired: "yes", status: "drafted", authority: "Synthetic City", fee: "125.00" });
      expect(first.status, JSON.stringify(first.body)).toBe(201);
      expect(first.body.permit.fee).toEqual({ known: true, value: "125.00" }); // the General contractor sees the fee, a job cost
      expect((await get(allen, `/api/projects/${exec.projectId}/permit`)).body.permit.fee).toBeUndefined(); // the Project manager never does
      expect((await permit(allen, { permitRequired: "yes", status: "applied" })).status).toBe(403);
      const none = await post(jaran, `/api/projects/${exec.projectId}/permits`, { idempotencyKey: key("permit"), expectedCurrentPermitId: first.body.permit.id, permitRequired: "no", noPermitReason: "Synthetic: roof tear-off only" });
      expect(none.status).toBe(403);
      expect((await post(w.ownerA, `/api/projects/${exec.projectId}/permits`, { idempotencyKey: key("permit"), expectedCurrentPermitId: first.body.permit.id, permitRequired: "no", noPermitReason: "Synthetic: roof tear-off only" })).status).toBe(201);
      const punch = await post(jaran, `/api/projects/${exec.projectId}/punch-items`, { idempotencyKey: key("punch"), text: "Synthetic: re-seal the vent boot", status: "open" });
      expect(punch.status, JSON.stringify(punch.body)).toBe(201);
      expect((await post(jaran, `/api/projects/${exec.projectId}/completion`, { idempotencyKey: key("done"), kind: "paperwork" })).status).toBe(403);
      expect((await post(jaran, `/api/projects/${exec.projectId}/completion`, { idempotencyKey: key("done"), kind: "closed" })).status).toBe(403);
      expect((await post(jaran, `/api/projects/${exec.projectId}/closeout-documents`, { idempotencyKey: key("doc"), kind: "completion_certificate" })).status).toBe(403);
      const closeout = await get(jaran, `/api/projects/${exec.projectId}/closeout`);
      expect(closeout.status).toBe(200);
      expect(closeout.body.money).toBeNull();
      for (const m of [gabe, allen]) {
        const r = await get(m, `/api/projects/${exec.projectId}/closeout`);
        expect(r.status, m.email).toBe(200);
        expect(r.body.money, m.email).toBeNull();
        expect(JSON.stringify(r.body)).not.toContain("$");
      }
    });

    it("lets the General contractor read and change a crew's rate override and refuses pay-to and terms; Sales, the Project manager and Crew are refused all three", async () => {
      const made = await post(w.ownerA, "/api/crew-members", { idempotencyKey: key("crew"), displayName: "Synthetic Crew Rate", trades: ["shingle"], payTo: "Synthetic Payee LLC", paymentTerms: "net 15", rateOverride: "40.00", form1099: true });
      expect(made.status, JSON.stringify(made.body)).toBe(201);
      const id = made.body.crewMember.id as string;
      const list = await get(jaran, "/api/crew-members");
      expect(list.status).toBe(200);
      const mine = list.body.crewMembers.find((c: { id: string }) => c.id === id);
      expect(mine.rateOverride).toBe("40.00");
      expect(JSON.stringify(list.body)).not.toMatch(/Synthetic Payee|net 15|payTo|paymentTerms|form1099|documents/);
      const changed = await w.request(jaran, "PATCH", `/api/crew-members/${id}`, { revision: made.body.crewMember.revision, rateOverride: "42.50" });
      expect(changed.status, JSON.stringify(changed.body)).toBe(200);
      expect(changed.body.crewMember.rateOverride).toBe("42.50");
      expect(changed.body.crewMember.payTo).toBeUndefined();
      for (const body of [{ payTo: "Someone Else" }, { paymentTerms: "net 60" }, { rateOverride: "50.00", payTo: "Someone Else" }, { displayName: "Renamed" }]) {
        expect((await w.request(jaran, "PATCH", `/api/crew-members/${id}`, { revision: changed.body.crewMember.revision, ...body })).status, JSON.stringify(body)).toBe(403);
      }
      // The database says the same: a direct update of pay-to or terms as the General contractor is refused, a rate change is not.
      expect(await asMember(w, jaran, (c) => attemptWithMessage(c, "update crew_member set pay_to = 'x' where id = $1", [id]))).toMatch(/^42501/);
      expect(await asMember(w, jaran, (c) => attemptWithMessage(c, "update crew_member set payment_terms = 'x' where id = $1", [id]))).toMatch(/^42501/);
      expect(await asMember(w, jaran, (c) => attemptWithMessage(c, "update crew_member set rate_override_cents = 4300 where id = $1", [id]))).toBe("no error");
      expect(await asMember(w, jaran, (c) => attemptWithMessage(c, "insert into crew_member (company_id, display_name, idempotency_key, request_sha256, created_by) values (app_company_id(), 'x', 'abcdefgh12', repeat('0', 64), app_user_id())"))).toMatch(/^42501/);
      for (const m of [gabe, allen, w.crewA]) {
        expect((await get(m, "/api/crew-members")).status, m.email).toBe(403);
        expect((await w.request(m, "PATCH", `/api/crew-members/${id}`, { revision: 1, rateOverride: "1.00" })).status, m.email).toBe(403);
        expect(await asMember(w, m, (c) => attemptWithMessage(c, "update crew_member set rate_override_cents = 100 where id = $1", [id])), m.email).toMatch(/^42501/);
      }
    });

    it("refuses the hold override, change-order approval and payment writes for the General contractor and the Project manager, in the route and the database", async () => {
      for (const m of [jaran, allen]) {
        expect((await post(m, `/api/agreements/${exec.agreementId}/release-hold`, { revision: 1, override: { reason: "Synthetic: x" } })).status, m.email).toBe(403);
        expect((await post(m, `/api/agreements/${exec.agreementId}/payments`, { kind: "payment", amount: "1.00" })).status, m.email).toBe(403);
        expect((await post(m, `/api/agreements/${exec.agreementId}/invoices`, { idempotencyKey: key("inv"), installment: "deposit" })).status, m.email).toBe(403);
        expect((await post(m, `/api/agreements/${exec.agreementId}/payment-schedules`, { idempotencyKey: key("ps") })).status, m.email).toBe(403);
        for (const table of ["payment_event", "payment_schedule", "payment_document", "work_day"]) {
          expect(await asMember(w, m, (c) => attemptWithMessage(c, `insert into ${table} (company_id) values (app_company_id())`)), `${m.email} ${table}`).toMatch(/^42501: only an active Owner\/Admin/);
        }
        expect(await asMember(w, m, (c) => attemptWithMessage(c, "update agreement set hold_release_kind = 'owner_override', hold_override_reason = 'x' where id = $1", [exec.agreementId])), m.email).toMatch(/^42501/);
      }
    });
  });

  describe("the permission store", () => {
    it("lets the Owner or an Admin change a role's rights and add a permission for one person, with its history, and applies it at the next action", async () => {
      const probe = () => post(allen, `/api/projects/${exec.projectId}/estimate-options`, { name: "Probe", idempotencyKey: key("opt") });
      expect([403]).not.toContain((await probe()).status);
      const narrowed = await post(w.ownerA, "/api/permissions/roles", { role: "project_manager", area: "quote", level: "read" });
      expect(narrowed.status, JSON.stringify(narrowed.body)).toBe(201);
      expect((await probe()).status).toBe(403); // the very next request, no new sign-in
      expect((await get(allen, `/api/projects/${exec.projectId}/quote`)).status).toBe(200); // read stays
      expect((await post(w.ownerA, "/api/permissions/roles", { role: "project_manager", area: "quote", level: "full" })).status).toBe(201);
      expect((await probe()).status).not.toBe(403);
      // One person: Jaran reads the payments tab only when an Owner adds it, as Read.
      expect((await get(jaran, `/api/projects/${exec.projectId}/payments`)).status).toBe(403);
      const added = await post(w.ownerA, "/api/permissions/members", { membershipId: await membershipId(jaran), area: "payments", level: "read" });
      expect(added.status, JSON.stringify(added.body)).toBe(201);
      expect((await get(jaran, `/api/projects/${exec.projectId}/payments`)).status).toBe(200);
      expect((await post(jaran, `/api/agreements/${exec.agreementId}/invoices`, { idempotencyKey: key("inv"), installment: "deposit" })).status).toBe(403);
      expect((await post(w.ownerA, "/api/permissions/members", { membershipId: await membershipId(jaran), area: "payments", level: "removed" })).status).toBe(201);
      expect((await get(jaran, `/api/projects/${exec.projectId}/payments`)).status).toBe(403);
      const store = await get(w.ownerA, "/api/permissions");
      expect(store.status).toBe(200);
      expect(store.body.history.length).toBeGreaterThanOrEqual(4);
      expect(store.body.locks.length).toBe(FIXED_LOCKS.length);
      // Append-only: no update, no delete, even by the owner of the database.
      await expect(w.pool.query("update role_permission set level = 'none'")).rejects.toThrow(/append-only/);
      await expect(w.pool.query("delete from member_permission")).rejects.toThrow(/append-only/);
      // The audit trail has each change.
      expect(Number((await w.pool.query<{ n: string }>("select count(*) as n from audit_event where table_name in ('role_permission', 'member_permission')")).rows[0]!.n)).toBeGreaterThanOrEqual(4);
      // Only the Owner or an Admin may write the store, in the route and the database.
      for (const m of [allen, jaran, gabe, w.crewA]) {
        expect((await post(m, "/api/permissions/roles", { role: "estimator", area: "quote", level: "none" })).status, m.email).toBe(403);
        expect(await asMember(w, m, (c) => attemptWithMessage(c, "insert into role_permission (company_id, role, area, level) values (app_company_id(), 'estimator', 'quote', 'none')")), m.email).toMatch(/^42501/);
      }
    });

    it("puts the stored changes, the added permissions and the Owner marker in the record export", async () => {
      const res = await fetch(`${w.baseURL}/api/exports`, { method: "POST", headers: { cookie: w.ownerA.cookie, origin: w.baseURL } });
      expect(res.status).toBe(200);
      const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
      const roles = strFromU8(files["csv/role_permission.csv"]!);
      expect(roles).toContain("project_manager");
      expect(roles.split("\r\n")[0]).toContain("level");
      expect(strFromU8(files["csv/member_permission.csv"]!)).toContain("payments");
      expect(strFromU8(files["csv/membership.csv"]!).split("\r\n")[0]).toContain("is_owner");
    });

    it("refuses a stored row that would open a fixed lock, in the route and the database; and a row that reached the table anyway opens nothing", async () => {
      // The route and the database refuse every area behind a lock, Payments and Customer amounts as Full, and the City's owner names for the General contractor.
      const refusals: Array<[string, string, string]> = [
        ["general_contractor", "approve", "full"], ["general_contractor", "settings", "read"], ["project_manager", "people", "read"], ["estimator", "viewAs", "read"],
        ["general_contractor", "takePayment", "full"], ["project_manager", "commission", "read"], ["general_contractor", "commission", "full"], ["estimator", "commission", "read"],
        ["general_contractor", "payments", "full"], ["general_contractor", "amounts", "full"], ["estimator", "payments", "full"],
        ["general_contractor", "cityOwnerNames", "read"], ["general_contractor", "cityMailingContractor", "read"], ["project_manager", "cityRefresh", "read"], ["estimator", "words", "full"],
        ["crew", "quote", "read"], ["owner_admin", "quote", "none"],
      ];
      for (const [role, area, level] of refusals) {
        const r = await post(w.ownerA, "/api/permissions/roles", { role, area, level });
        expect([400, 403], `${role} ${area} ${level} ${JSON.stringify(r.body)}`).toContain(r.status);
        const db = await asMember(w, w.ownerA, (c) => attemptWithMessage(c, "insert into role_permission (company_id, role, area, level) values (app_company_id(), $1, $2, $3)", [role, area, level]));
        expect(db, `${role} ${area} ${level}`).toMatch(/^(42501|22P02|23514)/);
      }
      // The SQL list and the domain list agree on every role, area and level.
      for (const role of MEMBER_ROLES) {
        for (const a of [...ACCESS_AREAS.map((x) => x.area), "nothing"]) {
          for (const level of ["none", "read", "full"] as const) {
            const { rows } = await w.pool.query<{ ok: boolean }>("select permission_cell_ok($1::member_role, $2, $3) as ok", [role, a, level]);
            expect(rows[0]!.ok, `${role} ${a} ${level}`).toBe(storeAllows(role as Role, a, level));
          }
        }
      }
      expect(Object.keys(STORE_RULES).every((a) => ACCESS_AREAS.some((x) => x.area === a))).toBe(true);
      // Rows written past the guard (the database owner's own session) open nothing: the lock answers first.
      const company = w.companyA;
      for (const role of ["project_manager", "estimator", "general_contractor"]) {
        for (const area of ACCESS_AREAS.map((x) => x.area)) {
          await w.pool.query("insert into role_permission (company_id, role, area, level, created_by) values ($1, $2, $3, 'full', $4)", [company, role, area, w.ownerA.userId]);
        }
      }
      for (const m of [jaran, gabe, allen]) {
        for (const area of ACCESS_AREAS.map((x) => x.area)) {
          await w.pool.query("insert into member_permission (company_id, membership_id, area, level, created_by) values ($1, $2, $3, 'full', $4)", [company, m.membershipId, area, w.ownerA.userId]);
        }
      }
      const lockedProbes: Array<[string, string, string, Member[]]> = [
        ["POST", `/api/agreements/${exec.agreementId}/release-hold`, "hold override", [jaran, gabe, allen]],
        ["POST", `/api/agreements/${exec.agreementId}/invoices`, "customer invoice", [jaran, gabe, allen]],
        ["POST", "/api/members", "invite", [jaran, gabe, allen]],
        ["POST", "/api/permissions/roles", "store", [jaran, gabe, allen]],
        ["POST", "/api/exports", "export", [jaran, gabe, allen]],
        ["POST", `/api/quote-versions/${ZERO}/void`, "void", [jaran, gabe, allen]],
        ["POST", `/api/quote-versions/${ZERO}/approve`, "approve", [jaran, gabe]],
      ];
      for (const [method, path, what, who] of lockedProbes) {
        for (const m of who) expect((await w.request(m, method, path, {})).status, `${what} ${m.email}`).toBe(403);
      }
      expect((await post(allen, `/api/quote-versions/${ZERO}/approve`, { revision: 1, snapshotSha256: "0".repeat(64) })).status).toBe(404); // the Project manager passes the lock
      for (const { action } of LOCKED_ACTIONS) expect(action).toBeTruthy();
    });

    it("keeps the Crew role without a price, with or without any stored row (FX02 extended)", async () => {
      await w.pool.query("insert into member_permission (company_id, membership_id, area, level, created_by) select $1, $2, area, 'full', $3 from unnest($4::text[]) as area", [w.companyA, w.crewA.membershipId, w.ownerA.userId, ACCESS_AREAS.map((a) => a.area)]);
      for (const path of ["/api/pricebook", `/api/projects/${exec.projectId}/quote`, `/api/projects/${exec.projectId}/materials`, `/api/projects/${exec.projectId}/payments`, "/api/company/rates", "/api/suppliers", `/api/projects/${exec.projectId}/closeout`, "/api/crew-members"]) {
        expect((await get(w.crewA, path)).status, path).toBe(403);
      }
    });
  });

  describe("the access matrix over the routes that exist today", () => {
    // [area, need, method, path]: one route per built area and level. The pending cells are the unit test's list: the server is stricter than
    // the table there until a later task builds the view that leaves money out.
    const probes = (): Array<[string, "read" | "full", string, string]> => [
      ["pipeline", "read", "GET", "/api/projects"],
      ["pipeline", "read", "GET", "/api/pipeline"], // A27a: the Pipeline page's list
      ["pipeline", "full", "PATCH", `/api/projects/${ZERO}`],
      ["leads", "full", "POST", "/api/projects"],
      ["maps", "read", "GET", "/api/properties"],
      ["canvass", "read", "GET", "/api/canvass"],
      ["canvass", "full", "POST", `/api/canvass/buildings/${ZERO}/events`],
      ["measure", "read", "GET", `/api/projects/${ZERO}/measurements`],
      ["measure", "full", "POST", `/api/projects/${ZERO}/measurements`],
      ["quote", "read", "GET", `/api/projects/${ZERO}/quote`],
      ["quote", "full", "POST", `/api/projects/${ZERO}/estimate-options`],
      ["cost", "read", "GET", "/api/suppliers"],
      ["cost", "full", "POST", `/api/projects/${ZERO}/cost-entries`],
      ["margin", "read", "GET", "/api/company/rates"],
      ["agreement", "read", "GET", `/api/projects/${ZERO}/agreement`],
      ["payments", "read", "GET", `/api/projects/${ZERO}/payments`],
      ["materials", "read", "GET", `/api/projects/${ZERO}/materials`],
      ["materials", "full", "POST", `/api/projects/${ZERO}/material-orders`],
      ["production", "read", "GET", `/api/projects/${ZERO}/permit`],
      ["production", "full", "POST", `/api/projects/${ZERO}/schedule-entries`],
      ["closeout", "read", "GET", `/api/projects/${ZERO}/closeout`],
      ["closeout", "full", "POST", `/api/projects/${ZERO}/punch-items`],
      ["pricebook", "read", "GET", "/api/pricebook"],
      ["pricebook", "full", "POST", "/api/pricebook/products"],
      ["permitRecord", "full", "POST", `/api/projects/${ZERO}/permits`],
      ["approve", "full", "POST", `/api/quote-versions/${ZERO}/approve`],
    ];
    const PENDING = new Set(["estimator:pipeline", "general_contractor:pipeline", "general_contractor:quote", "general_contractor:agreement", "general_contractor:pricebook"]);
    // Round 3: the Production Full probe is the schedule (schedule.manage), which the Project manager does not hold, as the table says; his site reviews show as a partial right in /api/me/access, so he is no longer pending.

    it("answers 403 or not, for each role and each built area, as the design's table says, except the listed pending cells", async () => {
      // Start from a clean store: the lock test above wrote rows past the guard.
      await w.pool.query("alter table role_permission disable trigger user");
      await w.pool.query("alter table member_permission disable trigger user");
      await w.pool.query("delete from role_permission");
      await w.pool.query("delete from member_permission");
      const seats: Array<[Role, Member]> = [["owner_admin", w.ownerA], ["project_manager", allen], ["estimator", gabe], ["general_contractor", jaran]];
      const rows: string[] = [];
      for (const [role, m] of seats) {
        for (const [area, need, method, path] of probes()) {
          const cell = role === "owner_admin" ? "do" : area === "approve" ? (role === "project_manager" ? "do" : "none") : areaCell(role, area);
          const level = cellLevel(role, cell);
          const allowed = need === "read" ? level !== "none" : level === "full";
          const r = await w.request(m, method, path, method === "GET" ? undefined : {});
          const gave = r.status !== 403 && r.status !== 401;
          if (PENDING.has(`${role}:${area}`) && gave !== allowed) continue;
          if (gave !== allowed) rows.push(`${role} ${area} ${need}: table says ${allowed ? "yes" : "no"}, server answered ${r.status}`);
        }
      }
      expect(rows).toEqual([]);
      // Crew has no column in the design and reaches none of these routes.
      for (const [area, , method, path] of probes()) expect((await w.request(w.crewA, method, path, method === "GET" ? undefined : {})).status, `crew ${area}`).toBe(403);
      expect(AREA_ACTIONS).toBeTruthy();
    });
  });

  describe("the General contractor's amounts and the Project manager's amounts", () => {
    it("shows the General contractor no customer amount unless the Owner adds it, and the Project manager the amounts on every job", async () => {
      // A15: he reads the quote with every amount left out until the Owner adds the permission; the Project manager reads the amounts.
      const bare = await get(jaran, `/api/projects/${exec.projectId}/quote`);
      expect(bare.status).toBe(200);
      expect(JSON.stringify(bare.body)).not.toMatch(/total|"price|cents/i);
      expect((await get(allen, `/api/projects/${exec.projectId}/quote`)).status).toBe(200);
      // "Customer amounts" (Read) plus the quote area opens the same routes for him; payments stay shut.
      for (const area of ["amounts", "quote"]) expect((await post(w.ownerA, "/api/permissions/members", { membershipId: jaran.membershipId, area, level: "read" })).status).toBe(201);
      expect((await get(jaran, `/api/projects/${exec.projectId}/quote`)).status).toBe(200);
      expect((await get(jaran, `/api/projects/${exec.projectId}/payments`)).status).toBe(403);
      const day = await today(w);
      expect(day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });
  });

  // ---------- review round 1 ----------
  describe("review round 1", () => {
    const clearStore = async () => {
      await w.pool.query("alter table role_permission disable trigger user");
      await w.pool.query("alter table member_permission disable trigger user");
      await w.pool.query("delete from role_permission");
      await w.pool.query("delete from member_permission");
      await w.pool.query("alter table role_permission enable trigger user");
      await w.pool.query("alter table member_permission enable trigger user");
    };
    const grantCosts = async (m: Member, on: boolean) => {
      const role = m === allen ? "project_manager" : "estimator";
      expect((await setRole(w.ownerA, m, role, { internalCostGrant: on })).status).toBe(200);
    };

    it("fix 1: a supplier price is written only by a person who sees it: pricebook.manage plus the cost grant, in the route and the database", async () => {
      await clearStore();
      const book = (await get(w.ownerA, "/api/pricebook")).body as { lines: Array<{ products: Array<{ id: string }> }> };
      const id = book.lines.flatMap((l) => l.products)[0]!.id;
      const price = (m: Member) => post(m, `/api/pricebook/products/${id}/prices`, { price: "12.34", source: "Synthetic store" });
      // The store never gives Sales or the Project manager a role-wide Full on the pricebook, nor the General contractor any Full.
      for (const role of ["estimator", "project_manager", "general_contractor"]) {
        expect((await post(w.ownerA, "/api/permissions/roles", { role, area: "pricebook", level: "full" })).status, role).toBe(403);
        expect((await post(w.ownerA, "/api/permissions/roles", { role, area: "pricebook", level: "read" })).status, role).toBe(201);
        const raw = await asMember(w, w.ownerA, (c) => attemptWithMessage(c, "insert into role_permission (company_id, role, area, level) values (app_company_id(), $1, 'pricebook', 'full')", [role]));
        expect(raw, role).toMatch(/^42501/);
      }
      // One person's Full needs the grant: refused without it, in the route and the database; the General contractor never gets it.
      expect((await post(w.ownerA, "/api/permissions/members", { membershipId: gabe.membershipId, area: "pricebook", level: "full" })).status).toBe(403);
      expect(await asMember(w, w.ownerA, (c) => attemptWithMessage(c, "insert into member_permission (company_id, membership_id, area, level) values (app_company_id(), $1, 'pricebook', 'full')", [gabe.membershipId]))).toMatch(/^42501/);
      expect((await post(w.ownerA, "/api/permissions/members", { membershipId: jaran.membershipId, area: "pricebook", level: "full" })).status).toBe(403);
      // Just above, the stored role-wide read on the pricebook narrowed Sales and the Project manager. It is the General contractor's own default level, so it takes nothing from him (A43 review round 2).
      for (const m of [gabe, allen]) expect((await price(m)).status, `${m.email} before`).toBe(403);
      expect((await price(jaran)).status, "jaran before").toBe(201);
      // With the grant and Full for the person: the write works. Take the grant away and the stored Full opens nothing.
      await grantCosts(allen, true);
      expect((await post(w.ownerA, "/api/permissions/members", { membershipId: allen.membershipId, area: "pricebook", level: "full" })).status).toBe(201);
      const ok = await price(allen);
      expect(ok.status, JSON.stringify(ok.body)).toBe(201);
      expect((await post(allen, `/api/pricebook/products/${id}/flags`, { kind: "stale", reason: "Synthetic" })).status).toBe(201);
      expect((await get(allen, "/api/me/access")).body.areas.find((a: { area: string }) => a.area === "pricebook").level).toBe("full");
      await grantCosts(allen, false);
      expect((await price(allen)).status).toBe(403);
      expect((await get(allen, "/api/me/access")).body.areas.find((a: { area: string }) => a.area === "pricebook").level).toBe("read");
      // The database floor: a price event by Sales or the Project manager without the grant, even from a stored row, is refused; with it, written.
      const raw = (m: Member) => asMember(w, m, (c) => attemptWithMessage(c,
        "insert into price_event (company_id, product_id, kind, price_cents, source, observed_at, store_label, entered_by) values (app_company_id(), $1, 'observed', 999, 'Synthetic', now(), 'Synthetic store', app_user_id())", [id]));
      expect(await raw(gabe)).toMatch(/^42501: only an active Owner\/Admin or General contractor, or Sales or a Project manager with "Sees internal costs"/);
      expect(await raw(allen)).toMatch(/^42501/);
      expect(await raw(jaran)).toBe("no error"); // A43: the General contractor writes supplier prices (migration 055)
      await grantCosts(allen, true);
      expect(await raw(allen)).toBe("no error");
      expect(await raw(w.ownerA)).toBe("no error");
      await grantCosts(allen, false);
      await clearStore();
    });

    it("fix 1: A43 opens the General contractor's supplier-price write; adding a product stays refused to him", async () => {
      expect((await post(jaran, "/api/pricebook/products", { recipeLine: "drip_edge", packageUnit: "piece", name: "Synthetic gc" })).status).toBe(403);
      const { WITHHELD } = await import("../../server/authorize");
      expect(WITHHELD.find((x) => x.role === "general_contractor" && x.action === "pricebook.manage")).toBeDefined(); // no role-wide Full; the narrow right is pricebook.price
    });

    it("fix 2: only the Owner brings a removed Admin back, in SQL (nothing in the routes does)", async () => {
      const a1 = await w.addMember(w.companyA, "owner_admin", "admin-r1a@company-a.test");
      const a2 = await w.addMember(w.companyA, "owner_admin", "admin-r1b@company-a.test");
      const row = async (m: Member) => (await w.pool.query<{ id: string }>("select id from membership where company_id = $1 and user_id = $2", [w.companyA, m.userId])).rows[0]!.id;
      expect((await w.request(w.ownerA, "DELETE", `/api/members/${(await members()).find((m) => m.user_id === a2.userId)!.id}`)).status).toBe(200);
      const unrevoke = (as: Member, id: string) => asMember(w, as, (c) => attemptWithMessage(c, "update membership set revoked_at = null where id = $1", [id]));
      const id2 = await row(a2);
      expect(await unrevoke(a1, id2)).toMatch(/^42501: only the Owner restores a removed Admin/);
      // A removed Sales member is not an Admin: an Admin may still bring that seat back (the Owner's rule is for Admin seats).
      expect(await unrevoke(w.ownerA, id2)).toBe("no error");
      await w.pool.query("update membership set revoked_at = now() where company_id = $1 and role = 'owner_admin' and not is_owner", [w.companyA]);
      expect((await w.pool.query("select count(*)::int as n from membership where id = $1 and revoked_at is not null", [id2])).rows[0]!.n).toBe(1);
      expect(a1.userId).toBeTruthy();
    });

    it("fix 3: the store refuses a level the database guards refuse, and the matching write is refused in the route and the database either way", async () => {
      await clearStore();
      const cases: Array<[string, string, Member, string, string]> = [
        ["estimator", "materials", gabe, "POST", "/api/suppliers"],
        ["estimator", "cost", gabe, "POST", `/api/projects/${exec.projectId}/cost-entries`],
        ["estimator", "production", gabe, "POST", `/api/projects/${exec.projectId}/schedule-entries`],
        ["general_contractor", "quote", jaran, "POST", `/api/projects/${exec.projectId}/estimate-options`],
        ["project_manager", "permitRecord", allen, "POST", `/api/projects/${exec.projectId}/permits`],
        ["project_manager", "closeout", allen, "POST", `/api/projects/${exec.projectId}/punch-items`],
      ];
      for (const [role, area, m, method, path] of cases) {
        const r = await post(w.ownerA, "/api/permissions/roles", { role, area, level: "full" });
        expect(r.status, `${role} ${area} ${JSON.stringify(r.body)}`).toBe(403);
        expect((await post(w.ownerA, "/api/permissions/members", { membershipId: m.membershipId, area, level: "full" })).status, `${role} ${area} member`).toBe(403);
        expect(await asMember(w, w.ownerA, (c) => attemptWithMessage(c, "insert into role_permission (company_id, role, area, level) values (app_company_id(), $1, $2, 'full')", [role, area]))).toMatch(/^42501/);
        expect((await w.pool.query<{ ok: boolean }>("select permission_cell_ok($1::member_role, $2, 'full') as ok", [role, area])).rows[0]!.ok).toBe(false);
        // Read is allowed, and still opens no write; the write answers 403 whatever is stored.
        expect((await post(w.ownerA, "/api/permissions/roles", { role, area, level: "read" })).status, `${role} ${area} read`).toBe(201);
        expect((await w.request(m, method, path, {})).status, `${role} ${area} write`).toBe(403);
      }
      // Rows that reached the table past the guard open nothing either.
      for (const [role, area, m, method, path] of cases) {
        await w.pool.query("insert into role_permission (company_id, role, area, level, created_by) values ($1, $2, $3, 'full', $4)", [w.companyA, role, area, w.ownerA.userId]);
        await w.pool.query("insert into member_permission (company_id, membership_id, area, level, created_by) values ($1, $2, $3, 'full', $4)", [w.companyA, m.membershipId, area, w.ownerA.userId]);
        expect((await w.request(m, method, path, {})).status, `${role} ${area} past the guard`).toBe(403);
      }
      // Where the database does accept the role, the stored Full works end to end: the General contractor's own areas.
      await clearStore();
      expect((await post(w.ownerA, "/api/permissions/roles", { role: "general_contractor", area: "materials", level: "full" })).status).toBe(201);
      expect((await post(jaran, "/api/suppliers", { idempotencyKey: key("sup"), name: "Synthetic Yard R1", kind: "other" })).status).toBe(201);
      expect((await post(w.ownerA, "/api/permissions/roles", { role: "estimator", area: "quote", level: "full" })).status).toBe(201);
      await clearStore();
    });

    it("fix 5: the commission basis is the commission lock's: the Owner or an Admin only, whatever cost or margin a person holds", async () => {
      await clearStore();
      const closeout = (m: Member) => get(m, `/api/projects/${exec.projectId}/closeout`);
      const owner = await closeout(w.ownerA);
      expect(owner.status, JSON.stringify(owner.body)).toBe(200);
      expect(owner.body.commission, "the Owner sees the basis").not.toBeNull();
      await grantCosts(allen, true);
      await grantCosts(gabe, true);
      expect((await post(w.ownerA, "/api/permissions/members", { membershipId: jaran.membershipId, area: "margin", level: "read" })).status).toBe(201);
      expect((await post(w.ownerA, "/api/permissions/roles", { role: "project_manager", area: "margin", level: "read" })).status).toBe(201);
      expect((await post(w.ownerA, "/api/permissions/roles", { role: "general_contractor", area: "margin", level: "read" })).status).toBe(201);
      for (const m of [allen, gabe, jaran]) {
        const r = await closeout(m);
        expect(r.status, `${m.email} ${JSON.stringify(r.body)}`).toBe(200);
        expect(r.body.commission, `${m.email} sees no commission basis`).toBeNull();
        expect(JSON.stringify(r.body)).not.toMatch(/profit/i);
      }
      await grantCosts(allen, false);
      await grantCosts(gabe, false);
      await clearStore();
    });

    it("note: Sales and the Project manager hand over an agreement while the agreement is approved, though its quote version is already issued", async () => {
      const p = await approvedProject(w, false);
      const agreement = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
      // The Owner hands over the quote in person first: the version becomes issued, which is the normal time for an agreement.
      const [first] = await queue(w, { purpose: "quote", versionId: p.versionId, recipients: [{ projectContactId: p.owner.projectContactId, channel: "in_person" }] });
      expect((await post(w.ownerA, `/api/deliveries/${first!.id}/handoff`, {})).status).toBe(200);
      expect((await w.pool.query<{ state: string }>("select state from estimate_version where id = $1", [p.versionId])).rows[0]!.state).toBe("issued");
      const hand = (m: Member, purpose: string) => post(m, "/api/deliveries", { idempotencyKey: key("hand"), purpose, versionId: p.versionId, agreementId: agreement.id, mode: "manual", recipients: [{ projectContactId: p.owner.projectContactId, channel: "in_person" }] });
      await w.pool.query("update project set sold_by = $2 where id = $1", [p.projectId, gabe.userId]); // A15: his job
      expect((await hand(gabe, "quote")).status).toBe(409); // a quote still goes only while its version is approved
      for (const m of [gabe, allen]) {
        const r = await hand(m, "agreement");
        expect(r.status, `${m.email} ${JSON.stringify(r.body)}`).toBe(201);
      }
      expect((await hand(jaran, "agreement")).status).toBe(403);
      // An executed agreement is no longer sent for signing: refused for Sales in the route (and the database's agreement check).
      const done = await post(gabe, "/api/deliveries", { idempotencyKey: key("hand"), purpose: "agreement", versionId: exec.versionId, agreementId: exec.agreementId, mode: "manual", recipients: [{ projectContactId: exec.owner.projectContactId, channel: "in_person" }] });
      expect(done.status, JSON.stringify(done.body)).toBe(409);
      // In the database, a direct insert by Sales for an issued version's approved agreement passes the role and version checks.
      const rawSql = `insert into delivery (company_id, project_id, version_id, agreement_id, purpose, channel, capability_mode, project_contact_id, recipient_snapshot, files, status, idempotency_key, request_sha256)
         values (app_company_id(), '${p.projectId}', '${p.versionId}', '${agreement.id}', 'agreement', 'in_person', 'manual', '${p.owner.projectContactId}', '-', '[]', 'queued', '${key("raw")}', '${"0".repeat(64)}')`;
      expect(await asMember(w, gabe, (c) => attemptWithMessage(c, rawSql))).not.toMatch(/queues a delivery|version_closed|agreement_closed/);
    });

    it("note: /api/me/access reports what the server really answers, for each role over a sample of areas", async () => {
      await clearStore();
      const sample: Array<[string, "read" | "full", string, string]> = [
        ["pipeline", "read", "GET", "/api/projects"],
        ["pipeline", "read", "GET", "/api/pipeline"],
        ["quote", "read", "GET", `/api/projects/${exec.projectId}/quote`],
        ["quote", "full", "POST", `/api/projects/${ZERO}/estimate-options`],
        ["cost", "read", "GET", "/api/suppliers"],
        ["cost", "full", "POST", `/api/projects/${ZERO}/cost-entries`],
        ["margin", "read", "GET", "/api/company/rates"],
        ["agreement", "read", "GET", `/api/projects/${exec.projectId}/agreement`],
        ["payments", "read", "GET", `/api/projects/${exec.projectId}/payments`],
        ["materials", "read", "GET", `/api/projects/${exec.projectId}/materials`],
        ["materials", "full", "POST", `/api/projects/${ZERO}/material-orders`],
        ["production", "full", "POST", `/api/projects/${ZERO}/schedule-entries`],
        ["closeout", "read", "GET", `/api/projects/${exec.projectId}/closeout`],
        ["closeout", "full", "POST", `/api/projects/${ZERO}/punch-items`],
        ["pricebook", "read", "GET", "/api/pricebook"],
        ["pricebook", "full", "POST", "/api/pricebook/products"],
        ["permitRecord", "full", "POST", `/api/projects/${ZERO}/permits`],
      ];
      // Two states: the defaults, then with Customer amounts and Margin read stored for the General contractor and Cost read for Sales.
      for (const state of ["defaults", "stored"]) {
        if (state === "stored") {
          for (const [role, area] of [["general_contractor", "amounts"], ["general_contractor", "margin"], ["estimator", "cost"], ["project_manager", "closeout"]]) {
            expect((await post(w.ownerA, "/api/permissions/roles", { role, area, level: "read" })).status).toBe(201);
          }
        }
        for (const [role, m] of [["project_manager", allen], ["estimator", gabe], ["general_contractor", jaran]] as Array<[string, Member]>) {
          const access = (await get(m, "/api/me/access")).body.areas as Array<{ area: string; level: string }>;
          const mismatches: string[] = [];
          for (const [area, need, method, path] of sample) {
            // A43: the General contractor's pricebook cell is Full, but adding a product stays Owner/Admin and grant holders (product_role_guard); his supplier-price writes are tested in a43-pricebook-roles.
            if (role === "general_contractor" && area === "pricebook" && need === "full") continue;
            const level = access.find((a) => a.area === area)!.level;
            const allowed = need === "read" ? level !== "none" : level === "full";
            const r = await w.request(m, method, path, method === "GET" ? undefined : {});
            const gave = r.status !== 403 && r.status !== 401;
            if (gave !== allowed) mismatches.push(`${state} ${role} ${area} ${need}: access says ${level}, server answered ${r.status}`);
          }
          expect(mismatches).toEqual([]);
        }
      }
      // A15: the General contractor's Pipeline is Full (he moves a job between Materials and Closeout) and he reads Quote and Agreement with every
      // amount left out, so the levels hold with or without a stored row.
      const gcAt = async () => (await get(jaran, "/api/me/access")).body.areas as Array<{ area: string; level: string }>;
      expect((await gcAt()).find((a) => a.area === "quote")!.level).toBe("read");
      await clearStore();
      const gcAccess = await gcAt();
      expect(gcAccess.find((a) => a.area === "pipeline")!.level).toBe("full");
      expect(gcAccess.find((a) => a.area === "quote")!.level).toBe("read");
    });
  });

  describe("review round 2", () => {
    const clearStore = async () => {
      await w.pool.query("alter table role_permission disable trigger user");
      await w.pool.query("alter table member_permission disable trigger user");
      await w.pool.query("delete from role_permission");
      await w.pool.query("delete from member_permission");
      await w.pool.query("alter table role_permission enable trigger user");
      await w.pool.query("alter table member_permission enable trigger user");
    };
    const grant = async (m: Member, role: string, on: boolean) => expect((await setRole(w.ownerA, m, role, { internalCostGrant: on })).status).toBe(200);
    const levels = async (m: Member) => Object.fromEntries(((await get(m, "/api/me/access")).body.areas as Array<{ area: string; level: string }>).map((a) => [a.area, a.level]));

    it("fix 1: job profit is the commission lock's and the contract total is a customer amount, in Materials", async () => {
      await clearStore();
      const mat = (m: Member) => get(m, `/api/projects/${exec.projectId}/materials`);
      const owner = await mat(w.ownerA);
      expect(owner.status).toBe(200);
      expect(owner.body.jobCosts.profit).toBeDefined();
      expect(owner.body.jobCosts.contract).toBeDefined();
      await grant(allen, "project_manager", true);
      await grant(gabe, "estimator", true);
      expect((await post(w.ownerA, "/api/permissions/roles", { role: "general_contractor", area: "margin", level: "read" })).status).toBe(201);
      for (const m of [allen, gabe, jaran]) {
        const r = await mat(m);
        expect(r.status, m.email).toBe(200);
        expect(r.body.jobCosts, `${m.email} reads direct costs`).toBeDefined();
        expect(r.body.jobCosts.direct, m.email).toBeDefined();
        expect(Object.keys(r.body.jobCosts), `${m.email} sees no profit`).not.toContain("profit");
      }
      // The General contractor sees no customer amount: no contract total either.
      expect((await mat(jaran)).body.jobCosts.contract).toBeUndefined();
      await grant(allen, "project_manager", false);
      await grant(gabe, "estimator", false);
      await clearStore();
    });

    it("fix 2: a product is added or changed only by Owner/Admin or Sales/PM with the cost grant, in SQL and in the route", async () => {
      await clearStore();
      const book = (await get(w.ownerA, "/api/pricebook")).body as { lines: Array<{ products: Array<{ id: string }> }> };
      const id = book.lines.flatMap((l) => l.products)[0]!.id;
      const crew = await w.addMember(w.companyA, "crew", "crew-r2@company-a.test");
      const upd = (m: Member) => asMember(w, m, (c) => attemptWithMessage(c, "update product set active = active where id = $1", [id]));
      const ins = (m: Member, sku: string) => asMember(w, m, (c) => attemptWithMessage(c,
        "insert into product (company_id, recipe_line, name, sku, package_unit, active) values (app_company_id(), 'drip_edge', 'Synthetic r2', $1, 'piece', false)", [sku]));
      for (const m of [gabe, allen, jaran, crew]) {
        expect(await upd(m), `${m.email} update`).toMatch(/^42501: only an active Owner\/Admin, or Sales or a Project manager with "Sees internal costs", adds or changes a product/);
        expect(await ins(m, `R2-${m.email}`), `${m.email} insert`).toMatch(/^42501/);
      }
      expect(await upd(w.ownerA)).toBe("no error");
      // A stored Margin read gives the General contractor cost.read, and still no product write: the route says what the database says.
      expect((await post(w.ownerA, "/api/permissions/roles", { role: "general_contractor", area: "margin", level: "read" })).status).toBe(201);
      expect((await w.request(jaran, "PATCH", `/api/pricebook/products/${id}`, { name: "Synthetic gc", revision: 1 })).status).toBe(403);
      await clearStore();
      await grant(gabe, "estimator", true);
      await grant(allen, "project_manager", true);
      for (const m of [gabe, allen]) expect(await upd(m), `${m.email} with the grant`).toBe("no error");
      expect(await ins(gabe, "R2-GRANTED")).toBe("no error");
      await grant(gabe, "estimator", false);
      await grant(allen, "project_manager", false);
      expect(await upd(gabe)).toMatch(/^42501/);
    });

    it("fix 3: /api/me/access reports Leads, Maps and Production as the roles really have them", async () => {
      await clearStore();
      const g = await levels(jaran);
      expect(g.leads, "the General contractor reads leads").toBe("read");
      expect(g.maps).toBe("read");
      for (const m of [gabe, allen]) expect((await levels(m)).maps, `${m.email} maps`).toBe("full");
      // Round 3: Leads is Full only where jobs can be listed and leads created: the Project manager yes, Sales no.
      expect((await levels(allen)).leads).toBe("full");
      expect((await levels(gabe)).leads, "Sales now list every open job (A15) and create leads").toBe("full");
      expect((await levels(allen)).production, "the Project manager records site reviews but does not schedule: Read, not Full").toBe("read");
      expect((await levels(gabe)).production).toBe("read");
      expect((await levels(jaran)).production).toBe("full");
      // A stored removal shows.
      expect((await post(w.ownerA, "/api/permissions/roles", { role: "general_contractor", area: "leads", level: "none" })).status).toBe(201);
      await clearStore();
    });

    it("note: nobody but the Owner changes a removed Admin's removal date", async () => {
      const a1 = await w.addMember(w.companyA, "owner_admin", "admin-r2a@company-a.test");
      const a2 = await w.addMember(w.companyA, "owner_admin", "admin-r2b@company-a.test");
      const id2 = (await members()).find((m) => m.user_id === a2.userId)!.id;
      expect((await w.request(w.ownerA, "DELETE", `/api/members/${id2}`)).status).toBe(200);
      const rewrite = (as: Member) => asMember(w, as, (c) => attemptWithMessage(c, "update membership set revoked_at = revoked_at - interval '1 day' where id = $1", [id2]));
      expect(await rewrite(a1)).toMatch(/^42501: only the Owner changes a removed Admin's record/);
      expect(await rewrite(w.ownerA)).toBe("no error");
    });
  });

  describe("review round 3", () => {
    const clearStore = async () => {
      await w.pool.query("alter table role_permission disable trigger user");
      await w.pool.query("alter table member_permission disable trigger user");
      await w.pool.query("delete from role_permission");
      await w.pool.query("delete from member_permission");
      await w.pool.query("alter table role_permission enable trigger user");
      await w.pool.query("alter table member_permission enable trigger user");
    };
    const grant = async (m: Member, role: string, on: boolean) => expect((await setRole(w.ownerA, m, role, { internalCostGrant: on })).status).toBe(200);
    const access = async (m: Member) => (await get(m, "/api/me/access")).body.areas as Array<{ area: string; level: string; partial: string[] }>;
    const keys = async (m: Member) => {
      const r = await get(m, `/api/projects/${exec.projectId}/materials`);
      expect(r.status, m.email).toBe(200);
      return r.body.jobCosts as Record<string, unknown> | undefined;
    };

    it("fix 1: the permit fee, the card fee and the totals that include them go only to those who see the permit fee", async () => {
      await clearStore();
      const both = ["cardFee", "direct", "permitFee", "recorded"];
      expect(Object.keys((await keys(w.ownerA))!).filter((k) => both.includes(k)).sort()).toEqual(both);
      // The Project manager with the grant: never the fee, and the totals are marked withheld (never zero).
      await grant(allen, "project_manager", true);
      const pm = (await keys(allen))!;
      expect(Object.keys(pm).filter((k) => both.includes(k)).sort()).toEqual(["direct", "recorded"]);
      expect(pm.direct).toEqual({ withheld: true });
      expect(pm.recorded).toEqual({ withheld: true });
      // Sales with the grant sees the fee (the table and permissions.md).
      await grant(gabe, "estimator", true);
      expect(Object.keys((await keys(gabe))!).filter((k) => both.includes(k)).sort()).toEqual(both);
      await grant(gabe, "estimator", false);
      await grant(allen, "project_manager", false);
      // A stored role-wide Margin read gives Sales and the Project manager cost.read, not the fee: Sales has no permit.fee without the grant.
      expect((await post(w.ownerA, "/api/permissions/roles", { role: "project_manager", area: "margin", level: "read" })).status).toBe(201);
      expect((await post(w.ownerA, "/api/permissions/roles", { role: "estimator", area: "margin", level: "read" })).status).toBe(201);
      for (const m of [allen, gabe]) {
        const k = await keys(m);
        expect(k, `${m.email} reads costs under the stored Margin read`).toBeDefined();
        expect(Object.keys(k!), m.email).not.toContain("permitFee");
        expect(Object.keys(k!), m.email).not.toContain("cardFee");
        expect(k!.direct, m.email).toEqual({ withheld: true });
        expect(k!.recorded, m.email).toEqual({ withheld: true });
      }
      await clearStore();
      // A35: the General contractor holds purchase.read, so he reads the job costs; with a stored Margin read he holds permit.fee and sees every line.
      expect(await keys(jaran)).toBeDefined();
      expect((await post(w.ownerA, "/api/permissions/roles", { role: "general_contractor", area: "margin", level: "read" })).status).toBe(201);
      expect(Object.keys((await keys(jaran))!).filter((k) => both.includes(k)).sort()).toEqual(both);
      await clearStore();
    });

    it("fix 2: /api/me/access says Full only when the area's read and all its Full actions pass", async () => {
      await clearStore();
      const sales = await access(gabe);
      const pmA = await access(allen);
      const at = (l: Array<{ area: string; level: string; partial: string[] }>, a: string) => l.find((x) => x.area === a)!;
      // Leads: Sales cannot list jobs (GET /api/projects is 403), so not Full; creating a lead shows as a partial right.
      expect((await w.request(gabe, "GET", "/api/projects")).status).toBe(200); // A15: Sales read every open job
      expect(at(sales, "leads").level).toBe("full");
      // Production: Allen records site reviews but does not schedule (POST schedule-entries is 403): Read plus a partial right.
      expect((await w.request(allen, "POST", `/api/projects/${ZERO}/schedule-entries`, {})).status).toBe(403);
      expect(at(pmA, "production").level).toBe("read");
      expect(at(pmA, "production").partial).toEqual(["sitereview.record"]);
      // Sales with the readiness grant records site reviews too, and is still not Full on Production.
      expect((await setRole(w.ownerA, gabe, "estimator", { readinessGrant: true })).status).toBe(200);
      expect((await w.request(gabe, "POST", `/api/projects/${ZERO}/schedule-entries`, {})).status).toBe(403);
      expect(at(await access(gabe), "production").level).toBe("read");
      expect((await setRole(w.ownerA, gabe, "estimator", { readinessGrant: false })).status).toBe(200);
      // A Project manager whose Pipeline is stored None cannot list jobs: Leads is not Full.
      expect((await post(w.ownerA, "/api/permissions/roles", { role: "project_manager", area: "pipeline", level: "none" })).status).toBe(201);
      expect((await w.request(allen, "GET", "/api/projects")).status).toBe(403);
      expect(at(await access(allen), "leads").level).not.toBe("full");
      await clearStore();
      // Maps still reads its Full from the cell for Sales and the Project manager; the General contractor reads.
      expect(at(await access(gabe), "maps").level).toBe("full");
      expect(at(await access(allen), "maps").level).toBe("full");
      expect(at(await access(jaran), "maps").level).toBe("read");
    });
  });
});
