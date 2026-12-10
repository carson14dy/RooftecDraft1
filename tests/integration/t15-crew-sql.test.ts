import { createHash, randomUUID } from "node:crypto";

import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { withTenant } from "../../server/db";
import { attemptWithMessage } from "./agreement-helpers";
import { hasDatabase, newProject, type Member, type World } from "./helpers";
import { asMember, executedAgreement, paymentsWorld, type ExecutedAgreement } from "./payment-sql-helpers";

// T15 (A16, S18, P11, C1): crew records, migration 028. Raw SQL as rooftec_app through the signed tenant context.
// crew_member is revisioned (Owner/Admin only, no tax id of any kind); job_document and crew_document are append-only.

describe.skipIf(!hasDatabase)("T15: crew records (migration 028)", () => {
  let w: World;
  let assigned: string;
  let unassigned: string;
  let exec: ExecutedAgreement;
  let memberId: string;
  const hash = createHash("sha256").update("synthetic").digest("hex");
  const k = () => `crew-${randomUUID()}`;
  const owner = <T>(fn: (c: pg.PoolClient) => Promise<T>) => asMember(w, w.ownerA, fn);

  const insertMember = (name: string, over: { userId?: string | null } = {}) =>
    [
      `insert into crew_member (company_id, display_name, user_id, idempotency_key, request_sha256) values ($1, $2, $3, $4, $5) returning id`,
      [w.companyA, name, over.userId ?? null, k(), hash],
    ] as const;
  const addMember = async (name: string, over: { userId?: string | null } = {}) => {
    const [sql, p] = insertMember(name, over);
    return owner(async (c) => (await c.query<{ id: string }>(sql, [...p])).rows[0]!.id);
  };

  const docSql = `insert into job_document (company_id, project_id, crew_member_id, kind, blob_key, sha256, media_type, byte_size, idempotency_key, request_sha256)
                  values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id`;
  const docParams = (o: { project?: string | null; crew?: string | null; kind: string; size?: number }) => [
    w.companyA, o.project ?? null, o.crew ?? null, o.kind, `blob/${randomUUID()}`, hash, "image/jpeg", o.size ?? 1000, k(), hash,
  ];
  const addDoc = (o: { project?: string | null; crew?: string | null; kind: string; size?: number }) =>
    owner(async (c) => (await c.query<{ id: string }>(docSql, docParams(o))).rows[0]!.id);
  const tryDoc = (m: Member, o: { project?: string | null; crew?: string | null; kind: string; size?: number }) =>
    asMember(w, m, (c) => attemptWithMessage(c, docSql, docParams(o)));

  const cdSql = `insert into crew_document (company_id, crew_member_id, kind, job_document_id, expires_on, supersedes_id, idempotency_key, request_sha256)
                 values ($1, $2, $3, $4, $5::date, $6, $7, $8) returning id`;
  const cdParams = (o: { crew: string; kind: string; doc: string; expires?: string | null; supersedes?: string | null }) => [
    w.companyA, o.crew, o.kind, o.doc, o.expires ?? null, o.supersedes ?? null, k(), hash,
  ];
  const tryCd = (m: Member, o: Parameters<typeof cdParams>[0]) => asMember(w, m, (c) => attemptWithMessage(c, cdSql, cdParams(o)));
  const addCd = (o: Parameters<typeof cdParams>[0]) =>
    owner(async (c) => (await c.query<{ id: string }>(cdSql, cdParams(o))).rows[0]!.id);

  beforeAll(async () => {
    w = await paymentsWorld("t15crew");
    assigned = (await newProject(w, w.ownerA, "1 Crew Test Ave")).projectId;
    unassigned = (await newProject(w, w.ownerA, "2 Crew Test Ave")).projectId;
    await w.pool.query("insert into crew_assignment (company_id, project_id, user_id, assigned_by) values ($1, $2, $3, $4)", [
      w.companyA, assigned, w.crewA.userId, w.ownerA.userId,
    ]);
    exec = await executedAgreement(w);
    memberId = await addMember("Synthetic Crew One", { userId: w.crewA.userId });
  });
  afterAll(async () => w?.close());

  describe("crew_member", () => {
    it("1: Owner/Admin inserts and updates; the revision bumps and both are audited", async () => {
      const id = await addMember("Synthetic Crew Two");
      const before = (await w.pool.query("select revision, created_by from crew_member where id = $1", [id])).rows[0];
      expect(before.revision).toBe(1);
      expect(before.created_by).toBe(w.ownerA.userId);
      await owner((c) => c.query("update crew_member set trades = $2, pay_to = 'Synthetic LLC', rate_override_cents = 4500, form_1099 = true where id = $1", [id, ["tear-off", "shingles"]]));
      const after = (await w.pool.query("select revision, trades, form_1099, rate_override_cents::text as r from crew_member where id = $1", [id])).rows[0];
      expect(after.revision).toBe(2);
      expect(after.trades).toEqual(["tear-off", "shingles"]);
      expect(after.form_1099).toBe(true);
      expect(after.r).toBe("4500");
      const audit = await w.pool.query("select action from audit_event where record_id = $1 and table_name = 'crew_member' order by 1", [id]);
      expect(audit.rows.map((r) => r.action)).toEqual(["insert", "update"]);
    });

    it("2: Crew and Estimator are refused on insert and update (42501)", async () => {
      const [sql, p] = insertMember("Nope");
      for (const m of [w.crewA, w.estimatorA]) {
        expect(await asMember(w, m, (c) => attemptWithMessage(c, sql, [...p]))).toMatch(/^42501: /);
        expect(await asMember(w, m, (c) => attemptWithMessage(c, "update crew_member set display_name = 'x' where id = $1", [memberId]))).toMatch(/^42501: /);
      }
    });

    it("3: a linked user must be an active Crew member of the company", async () => {
      const [sqlE, pE] = insertMember("Bad Link", { userId: w.estimatorA.userId });
      expect(await owner((c) => attemptWithMessage(c, sqlE, [...pE]))).toMatch(/^23514: /);
      const [sqlO, pO] = insertMember("Bad Link B", { userId: w.ownerB.userId });
      expect(await owner((c) => attemptWithMessage(c, sqlO, [...pO]))).toMatch(/^23514: /);
      const [sqlD, pD] = insertMember("Dup Link", { userId: w.crewA.userId });
      expect(await owner((c) => attemptWithMessage(c, sqlD, [...pD]))).toMatch(/^23505: /);
    });

    it("4: malformed rows are refused; identity columns never change", async () => {
      expect(await owner((c) => attemptWithMessage(c, "update crew_member set rate_override_cents = 0 where id = $1", [memberId]))).toMatch(/^23514: /);
      expect(await owner((c) => attemptWithMessage(c, "update crew_member set display_name = '  ' where id = $1", [memberId]))).toMatch(/^23514: /);
      const many = Array.from({ length: 21 }, (_, i) => `t${i}`);
      expect(await owner((c) => attemptWithMessage(c, "update crew_member set trades = $2 where id = $1", [memberId, many]))).toMatch(/^23514: /);
      expect(await owner((c) => attemptWithMessage(c, "update crew_member set trades = $2 where id = $1", [memberId, [""]]))).toMatch(/^23514: /);
      expect(await owner((c) => attemptWithMessage(c, "update crew_member set idempotency_key = 'changed-key-1' where id = $1", [memberId]))).toMatch(/^42501: /);
      expect(await owner((c) => attemptWithMessage(c, "update crew_member set created_by = $2 where id = $1", [memberId, w.crewA.userId]))).toMatch(/^42501: /);
    });

    it("5: no column holds a tax identification number; the update grant is the eight columns; the trigger set", async () => {
      const cols = await w.pool.query("select table_name, column_name from information_schema.columns where table_schema = 'public' and table_name in ('crew_member', 'crew_document', 'job_document')");
      expect(cols.rows.filter((r) => /tin|ssn|ein|tax/i.test(r.column_name))).toEqual([]);
      const upd = await w.pool.query(
        "select column_name from information_schema.column_privileges where table_name = 'crew_member' and privilege_type = 'UPDATE' and grantee in ('rooftec_app', 'rooftec_web', 'PUBLIC') order by 1",
      );
      expect(upd.rows.map((r) => r.column_name)).toEqual(["active", "display_name", "form_1099", "pay_to", "payment_terms", "rate_override_cents", "trades", "user_id"]);
      const triggers = await w.pool.query("select tgname from pg_trigger where tgrelid = 'crew_member'::regclass and not tgisinternal order by 1");
      expect(triggers.rows.map((r) => r.tgname)).toEqual([
        "crew_member_audit", "crew_member_guard", "crew_member_no_delete", "crew_member_no_truncate", "crew_member_revision", "refuse_link_writes",
      ]);
    });

    it("6: delete and truncate are refused", async () => {
      await owner(async (c) => {
        expect(await attemptWithMessage(c, "delete from crew_member")).toMatch(/^42501: /);
        expect(await attemptWithMessage(c, "truncate crew_member")).toMatch(/^42501: /);
      });
    });
  });

  describe("job_document", () => {
    it("7: exactly one of project and crew member", async () => {
      expect(await tryDoc(w.ownerA, { kind: "receipt" })).toMatch(/^23514: /);
      expect(await tryDoc(w.ownerA, { kind: "receipt", project: assigned, crew: memberId })).toMatch(/^23514: /);
      expect(await addDoc({ kind: "receipt", project: assigned })).toMatch(/^[0-9a-f-]{36}$/);
      expect(await addDoc({ kind: "w9", crew: memberId })).toMatch(/^[0-9a-f-]{36}$/);
    });

    it("8: size over 50000000 and size 0 are refused; the limit is accepted", async () => {
      expect(await tryDoc(w.ownerA, { kind: "receipt", project: assigned, size: 50000001 })).toMatch(/^23514: /);
      expect(await tryDoc(w.ownerA, { kind: "receipt", project: assigned, size: 0 })).toMatch(/^23514: /);
      expect(await addDoc({ kind: "receipt", project: assigned, size: 50000000 })).toMatch(/^[0-9a-f-]{36}$/);
    });

    it("9: crew-record kinds need a crew member", async () => {
      for (const kind of ["insurance_certificate", "w9", "subcontract", "workers_comp", "exemption_certificate"]) {
        expect(await tryDoc(w.ownerA, { kind, project: assigned }), kind).toMatch(/^23514: /);
        expect(await addDoc({ kind, crew: memberId })).toMatch(/^[0-9a-f-]{36}$/);
      }
    });

    it("10: Crew inserts a delivery photo on an assigned project; created_by is forced", async () => {
      const id = await asMember(w, w.crewA, async (c) => (await c.query<{ id: string }>(docSql, docParams({ kind: "delivery_photo", project: assigned }))).rows[0]!.id);
      const row = (await w.pool.query("select created_by, created_xact from job_document where id = $1", [id])).rows[0];
      expect(row.created_by).toBe(w.crewA.userId);
      expect(row.created_xact).not.toBeNull();
      for (const kind of ["return_photo", "shift_code_photo", "field_form"]) {
        expect(await tryDoc(w.crewA, { kind, project: assigned }), kind).toBe("no error");
      }
    });

    it("11: Crew is refused on an unassigned project, on a w9, on other kinds and on crew-member rows", async () => {
      expect(await tryDoc(w.crewA, { kind: "delivery_photo", project: unassigned })).toMatch(/^42501: /);
      expect(await tryDoc(w.crewA, { kind: "w9", project: assigned })).toMatch(/^42501: /);
      expect(await tryDoc(w.crewA, { kind: "receipt", project: assigned })).toMatch(/^42501: /);
      expect(await tryDoc(w.crewA, { kind: "delivery_photo", crew: memberId })).toMatch(/^42501: /);
      expect(await tryDoc(w.crewA, { kind: "w9", crew: memberId })).toMatch(/^42501: /);
    });

    it("12: an ended assignment stops Crew", async () => {
      const p = (await newProject(w, w.ownerA, "3 Crew Test Ave")).projectId;
      await w.pool.query("insert into crew_assignment (company_id, project_id, user_id, assigned_by, ended_at, ended_by) values ($1, $2, $3, $4, now(), $4)", [
        w.companyA, p, w.crewA.userId, w.ownerA.userId,
      ]);
      expect(await tryDoc(w.crewA, { kind: "delivery_photo", project: p })).toMatch(/^42501: /);
    });

    it("13: Estimator is refused; a foreign project or crew member is a foreign key error", async () => {
      // A28 S3 (migration 102): Sales file on a job they sold; on another's job they are refused.
      const notTheirs = (await newProject(w, w.ownerA, "8 Not Theirs St")).projectId;
      await w.pool.query("update project set sold_by = $2 where id = $1", [notTheirs, w.ownerA.userId]);
      expect(await tryDoc(w.estimatorA, { kind: "delivery_photo", project: notTheirs })).toMatch(/^42501: /);
      expect(await tryDoc(w.estimatorA, { kind: "receipt", project: notTheirs })).toMatch(/^42501: /);
      const b = await newProject(w, w.ownerB, "9 Other Co St");
      expect(await tryDoc(w.ownerA, { kind: "receipt", project: b.projectId })).toMatch(/^23503: /);
      expect(await tryDoc(w.ownerA, { kind: "w9", crew: randomUUID() })).toMatch(/^23503: /);
    });

    it("14: update, delete and truncate are refused (42501); the row is audited; grants are select and insert", async () => {
      const id = await addDoc({ kind: "receipt", project: assigned });
      await owner(async (c) => {
        expect(await attemptWithMessage(c, "update job_document set kind = 'other'")).toMatch(/^42501: /);
        expect(await attemptWithMessage(c, "delete from job_document")).toMatch(/^42501: /);
        expect(await attemptWithMessage(c, "truncate job_document")).toMatch(/^42501: /);
      });
      expect((await w.pool.query("select action from audit_event where record_id = $1 and table_name = 'job_document'", [id])).rows).toEqual([{ action: "insert" }]);
      const g = await w.pool.query("select privilege_type from information_schema.role_table_grants where table_name = 'job_document' and grantee = 'rooftec_app' order by 1");
      expect(g.rows.map((r) => r.privilege_type)).toEqual(["INSERT", "SELECT"]);
    });
  });

  describe("crew_document", () => {
    let m2: string;
    beforeAll(async () => {
      m2 = await addMember("Synthetic Crew Three");
    });

    it("15: Owner/Admin only", async () => {
      const doc = await addDoc({ kind: "w9", crew: m2 });
      for (const m of [w.crewA, w.estimatorA]) {
        expect(await tryCd(m, { crew: m2, kind: "w9", doc })).toMatch(/^42501: /);
      }
    });

    it("16: the job document must belong to the same crew member and match the kind", async () => {
      const w9 = await addDoc({ kind: "w9", crew: m2 });
      const other = await addDoc({ kind: "w9", crew: memberId });
      const proj = await addDoc({ kind: "receipt", project: assigned });
      expect(await tryCd(w.ownerA, { crew: m2, kind: "subcontract", doc: w9 })).toMatch(/^23514: /);
      expect(await tryCd(w.ownerA, { crew: m2, kind: "w9", doc: other })).toMatch(/^23514: /);
      expect(await tryCd(w.ownerA, { crew: m2, kind: "w9", doc: proj })).toMatch(/^23514: /);
      const pairs: Array<[string, string]> = [["insurance_certificate", "insurance_certificate"], ["subcontract", "subcontract"], ["workers_comp", "workers_comp"], ["exemption", "exemption_certificate"]];
      const crew = await addMember("Synthetic Crew Four");
      for (const [kind, docKind] of pairs) {
        const d = await addDoc({ kind: docKind, crew });
        expect(await tryCd(w.ownerA, { crew, kind, doc: d }), kind).toBe("no error");
      }
    });

    it("17: the chain: first has no predecessor, later ones supersede the head, else RT409 document_moved", async () => {
      const crew = await addMember("Synthetic Crew Five");
      const d1 = await addDoc({ kind: "w9", crew });
      const d2 = await addDoc({ kind: "w9", crew });
      const d3 = await addDoc({ kind: "w9", crew });
      const first = await addCd({ crew, kind: "w9", doc: d1 });
      expect(await tryCd(w.ownerA, { crew, kind: "w9", doc: d2 })).toMatch(/^RT409: document_moved/);
      const second = await addCd({ crew, kind: "w9", doc: d2, supersedes: first });
      expect(await tryCd(w.ownerA, { crew, kind: "w9", doc: d3, supersedes: first })).toMatch(/^(RT409: document_moved|23505: )/);
      expect(await tryCd(w.ownerA, { crew, kind: "w9", doc: d3, supersedes: randomUUID() })).toMatch(/^(RT409: document_moved|23503: )/);
      expect(await tryCd(w.ownerA, { crew, kind: "w9", doc: d3, supersedes: second })).toBe("no error");
      // another kind starts its own chain
      const s = await addDoc({ kind: "subcontract", crew });
      expect(await tryCd(w.ownerA, { crew, kind: "subcontract", doc: s })).toBe("no error");
      // a superseded row of another kind cannot be named
      const s2 = await addDoc({ kind: "subcontract", crew });
      expect(await tryCd(w.ownerA, { crew, kind: "subcontract", doc: s2, supersedes: first })).toMatch(/^RT409: document_moved/);
    });

    it("18: a stale head is RT409 even when the named row exists", async () => {
      const crew = await addMember("Synthetic Crew Six");
      const [a, b, c3] = [await addDoc({ kind: "w9", crew }), await addDoc({ kind: "w9", crew }), await addDoc({ kind: "w9", crew })];
      const r1 = await addCd({ crew, kind: "w9", doc: a });
      await addCd({ crew, kind: "w9", doc: b, supersedes: r1 });
      // r1 is no longer the head; a second row that names it is a unique violation or document_moved, never accepted
      expect(await tryCd(w.ownerA, { crew, kind: "w9", doc: c3, supersedes: r1 })).not.toBe("no error");
    });

    it("19: an expiry date is allowed on insurance, workers comp and exemption only", async () => {
      const crew = await addMember("Synthetic Crew Seven");
      const w9 = await addDoc({ kind: "w9", crew });
      expect(await tryCd(w.ownerA, { crew, kind: "w9", doc: w9, expires: "2027-12-31" })).toMatch(/^23514: /);
      const sub = await addDoc({ kind: "subcontract", crew });
      expect(await tryCd(w.ownerA, { crew, kind: "subcontract", doc: sub, expires: "2027-12-31" })).toMatch(/^23514: /);
      const ins = await addDoc({ kind: "insurance_certificate", crew });
      expect(await tryCd(w.ownerA, { crew, kind: "insurance_certificate", doc: ins, expires: "2027-12-31" })).toBe("no error");
      const wc = await addDoc({ kind: "workers_comp", crew });
      expect(await tryCd(w.ownerA, { crew, kind: "workers_comp", doc: wc, expires: "2027-12-31" })).toBe("no error");
      const ex = await addDoc({ kind: "exemption_certificate", crew });
      expect(await tryCd(w.ownerA, { crew, kind: "exemption", doc: ex, expires: "2027-12-31" })).toBe("no error");
    });

    it("20: a row cannot supersede itself; update, delete and truncate are refused; audited; grants select and insert", async () => {
      const crew = await addMember("Synthetic Crew Eight");
      const d = await addDoc({ kind: "w9", crew });
      const id = await addCd({ crew, kind: "w9", doc: d });
      await owner(async (c) => {
        expect(await attemptWithMessage(c, "update crew_document set expires_on = null")).toMatch(/^42501: /);
        expect(await attemptWithMessage(c, "delete from crew_document")).toMatch(/^42501: /);
        expect(await attemptWithMessage(c, "truncate crew_document")).toMatch(/^42501: /);
      });
      expect((await w.pool.query("select action from audit_event where record_id = $1 and table_name = 'crew_document'", [id])).rows).toEqual([{ action: "insert" }]);
      const g = await w.pool.query("select privilege_type from information_schema.role_table_grants where table_name = 'crew_document' and grantee = 'rooftec_app' order by 1");
      expect(g.rows.map((r) => r.privilege_type)).toEqual(["INSERT", "SELECT"]);
      const n = (await w.pool.query("select 1 from pg_constraint where conrelid = 'crew_document'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%supersedes_id IS DISTINCT FROM id%'")).rowCount;
      expect(n).toBe(1);
    });
  });

  describe("tenancy", () => {
    it("21: company B sees none of company A's crew rows and cannot write into them", async () => {
      const d = await addDoc({ kind: "w9", crew: memberId });
      await withTenant(w.requests, { companyId: w.companyB, userId: w.ownerB.userId }, async (c) => {
        for (const t of ["crew_member", "job_document", "crew_document"]) {
          expect((await c.query(`select 1 from ${t}`)).rowCount, t).toBe(0);
        }
        expect(await attemptWithMessage(c, docSql, [w.companyA, null, memberId, "w9", "b/x", hash, "application/pdf", 10, k(), hash])).toMatch(/^42501: /);
        expect(await attemptWithMessage(c, cdSql, [w.companyB, memberId, "w9", d, null, null, k(), hash])).toMatch(/^(23503|42501): /);
      });
      expect((await w.pool.query("select count(*)::int as n from crew_member where company_id = $1", [w.companyA])).rows[0].n).toBeGreaterThan(0);
    });
  });

  describe("work_day for crew", () => {
    let today: string;
    let crewMember: string;
    const wdSql = `insert into work_day (company_id, agreement_id, party, crew_member_id, work_day, idempotency_key, request_sha256)
                   values ($1, $2, $3, $4, $5::date, $6, $7) returning id`;
    const wd = (party: string, crew: string | null) => [w.companyA, exec.agreementId, party, crew, today, k(), hash];
    beforeAll(async () => {
      today = (await w.pool.query<{ d: string }>("select to_char((now() at time zone time_zone)::date, 'YYYY-MM-DD') as d from agreement where id = $1", [exec.agreementId])).rows[0]!.d;
      crewMember = await addMember("Synthetic Crew Nine");
    });

    it("22: a crew row needs a crew member; a contractor row must not name one", async () => {
      expect(await owner((c) => attemptWithMessage(c, wdSql, wd("crew", null)))).toMatch(/^23514: /);
      expect(await owner((c) => attemptWithMessage(c, wdSql, wd("contractor", crewMember)))).toMatch(/^23514: /);
      expect(await owner((c) => attemptWithMessage(c, wdSql, wd("sub", crewMember)))).toMatch(/^23514: /);
    });

    it("23: a crew row for an active crew member is accepted and audited; a foreign member is a foreign key error", async () => {
      const id = await owner(async (c) => (await c.query<{ id: string }>(wdSql, wd("crew", crewMember))).rows[0]!.id);
      expect((await w.pool.query("select party, crew_member_id from work_day where id = $1", [id])).rows).toEqual([{ party: "crew", crew_member_id: crewMember }]);
      expect((await w.pool.query("select action from audit_event where record_id = $1 and table_name = 'work_day'", [id])).rows).toEqual([{ action: "insert" }]);
      expect(await owner((c) => attemptWithMessage(c, wdSql, wd("crew", randomUUID())))).toMatch(/^23503: /);
    });

    it("24: an inactive crew member's row is RT409 crew_inactive", async () => {
      const m = await addMember("Synthetic Crew Ten");
      await owner((c) => c.query("update crew_member set active = false where id = $1", [m]));
      expect(await owner((c) => attemptWithMessage(c, wdSql, wd("crew", m)))).toMatch(/^RT409: crew_inactive/);
    });

    it("25: contractor rows behave as before; Crew and Estimator are still refused", async () => {
      const id = await owner(async (c) => (await c.query<{ id: string }>(wdSql, wd("contractor", null))).rows[0]!.id);
      expect(id).toMatch(/^[0-9a-f-]{36}$/);
      expect(await asMember(w, w.crewA, (c) => attemptWithMessage(c, wdSql, wd("crew", crewMember)))).toMatch(/^42501: /);
      expect(await asMember(w, w.estimatorA, (c) => attemptWithMessage(c, wdSql, wd("contractor", null)))).toMatch(/^42501: /);
      expect(await owner((c) => attemptWithMessage(c, "update work_day set note = 'x'"))).toMatch(/^42501: /);
    });
  });
});
