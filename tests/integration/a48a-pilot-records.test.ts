import { randomBytes, randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { attemptWithMessage } from "./agreement-helpers";
import { createWorld, hasDatabase, type Member, newProject, type World } from "./helpers";
import { asMember } from "./payment-sql-helpers";

// A48a part 2 (migration 170): the paperwork fix log, the baseline and the review results. Append-only, Owner/Admin only. Synthetic data only.

const SHA = "0".repeat(64);
const k = (p: string) => `${p}-${randomBytes(6).toString("hex")}`;

describe.skipIf(!hasDatabase)("A48a part 2: pilot records (database)", () => {
  let w: World;
  let pm: Member;
  let projectA = "";
  let projectB = "";

  const line = (over: Record<string, unknown> = {}) => ({
    project_id: projectA, document_kind: "quote", document_id: randomUUID(), document_label: "Quote v1", what: "Wrong roof area on the quote", minutes: 20, ...over,
  });
  const insertFix = (c: import("pg").PoolClient, v: Record<string, unknown>) =>
    c.query(
      `insert into paperwork_fix (company_id, project_id, withdraws_id, document_kind, document_id, document_label, what, minutes, reason, idempotency_key, request_sha256)
       values (app_company_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id`,
      [v.project_id, v.withdraws_id ?? null, v.document_kind ?? null, v.document_id ?? null, v.document_label ?? null, v.what ?? null, v.minutes ?? null, v.reason ?? null, k("fix"), SHA],
    );
  const insertBaseline = (c: import("pg").PoolClient, over: Record<string, number> = {}) => {
    const v = { fixes: 2, arrive: 240, roof: 300, office: 90, photos: 40, ...over };
    return c.query(
      `insert into pilot_baseline (company_id, fixes, arrive_minutes, roof_minutes, office_minutes, photos_documents, idempotency_key, request_sha256)
       values (app_company_id(), $1, $2, $3, $4, $5, $6, $7) returning id`,
      [v.fixes, v.arrive, v.roof, v.office, v.photos, k("bl"), SHA],
    );
  };
  const insertReview = (c: import("pg").PoolClient, over: Record<string, unknown> = {}) => {
    const v = { figure: "wipe", result: "passed", day: "2026-01-02", who: "Carson", note: null, ...over };
    return c.query(
      `insert into pilot_review_result (company_id, figure, result, checked_on, checked_by_name, note, idempotency_key, request_sha256)
       values (app_company_id(), $1, $2, $3::date, $4, $5, $6, $7) returning id`,
      [v.figure, v.result, v.day, v.who, v.note, k("rv"), SHA],
    );
  };
  const attempt = (m: Member, fn: (c: import("pg").PoolClient) => Promise<unknown>) => asMember(w, m, (c) => attemptWithMessage(c, () => fn(c)));

  beforeAll(async () => {
    w = await createWorld();
    pm = await w.addMember(w.companyA, "project_manager", "pm-a48a2@company-a.test");
    projectA = (await newProject(w, w.ownerA, "1 Pilot Records Rd")).projectId;
    projectB = (await newProject(w, w.ownerB, "2 Pilot Records Rd")).projectId;
  }, 120_000);
  afterAll(async () => w?.close());

  it("writes one line of each table as the Owner, stamping who and when", async () => {
    await asMember(w, w.ownerA, async (c) => {
      await insertFix(c, line());
      await insertBaseline(c);
      await insertReview(c, { note: "Synthetic note" });
      for (const t of ["paperwork_fix", "pilot_baseline", "pilot_review_result"]) {
        const { rows } = await c.query(`select created_by, created_at, created_xact from ${t}`);
        expect(rows.length, t).toBe(1);
        expect(rows[0].created_by).toBe(w.ownerA.userId);
        expect(rows[0].created_xact).not.toBeNull();
      }
    });
  });

  it("refuses update, delete and truncate on every table, for the app and the Owner", async () => {
    for (const t of ["paperwork_fix", "pilot_baseline", "pilot_review_result"]) {
      const msgs = await asMember(w, w.ownerA, async (c) => [
        await attemptWithMessage(c, `update ${t} set company_id = company_id`),
        await attemptWithMessage(c, `delete from ${t}`),
        await attemptWithMessage(c, `truncate ${t}`),
      ]);
      for (const m of msgs) expect(m, t).not.toBe("no error");
    }
    // even the database owner's pool, which bypasses row-level security, cannot change or empty them
    for (const t of ["paperwork_fix", "pilot_baseline", "pilot_review_result"]) {
      for (const sql of [`update ${t} set company_id = company_id`, `delete from ${t}`, `truncate ${t}`]) {
        await expect(w.pool.query(sql), `${t}: ${sql}`).rejects.toThrow(/append|only|not allowed|refus/i);
      }
    }
  });

  it("keeps each company's rows to itself (row-level security)", async () => {
    await asMember(w, w.ownerB, async (c) => {
      await insertFix(c, line({ project_id: projectB }));
      await insertBaseline(c, { fixes: 7 });
      await insertReview(c, { figure: "export" });
    });
    await asMember(w, w.ownerA, async (c) => {
      expect((await c.query("select 1 from paperwork_fix where project_id = $1", [projectB])).rowCount).toBe(0);
      expect((await c.query("select 1 from pilot_baseline where fixes = 7")).rowCount).toBe(0);
      expect((await c.query("select 1 from pilot_review_result where figure = 'export'")).rowCount).toBe(0);
    });
    await asMember(w, w.ownerB, async (c) => {
      expect((await c.query("select 1 from paperwork_fix")).rowCount).toBe(1);
    });
    // company A's context cannot write a line for company B's job, nor under company B's id
    expect(await attempt(w.ownerA, (c) => insertFix(c, line({ project_id: projectB })))).toMatch(/^(23503|42501)/);
    expect(await attempt(w.ownerA, (c) =>
      c.query(
        `insert into pilot_baseline (company_id, fixes, arrive_minutes, roof_minutes, office_minutes, photos_documents, idempotency_key, request_sha256)
         values ($1, 1, 1, 1, 1, 1, $2, $3)`,
        [w.companyB, k("bl"), SHA],
      ))).toMatch(/^(42501|23514|P0001)/);
  });

  it("refuses a write by anyone but an active Owner/Admin", async () => {
    for (const m of [pm, w.estimatorA, w.crewA]) {
      for (const [name, fn] of [
        ["fix", (c: import("pg").PoolClient) => insertFix(c, line())],
        ["baseline", (c: import("pg").PoolClient) => insertBaseline(c)],
        ["review", (c: import("pg").PoolClient) => insertReview(c)],
      ] as const) {
        expect(await attempt(m, fn), `${m.email} ${name}`).toMatch(/^42501: only an active Owner\/Admin/);
      }
    }
    // an Owner whose membership has ended writes nothing
    const ended = await w.addMember(w.companyA, "owner_admin", "ended-a48a2@company-a.test");
    await w.pool.query("update membership set revoked_at = now() where id = $1", [ended.membershipId]);
    expect(await attempt(ended, (c) => insertBaseline(c))).toMatch(/^42501/);
  });

  it("refuses a fix line on a job that is not the company's, is deleted, or does not exist", async () => {
    expect(await attempt(w.ownerA, (c) => insertFix(c, line({ project_id: randomUUID() })))).toMatch(/^23503/);
    const gone = (await newProject(w, w.ownerA, "3 Pilot Records Rd")).projectId;
    const c0 = await w.pool.connect();
    try {
      await c0.query("set session_replication_role = replica");
      await c0.query("update project set status = 'retired', retirement_reason = 'no_response', retired_at = now(), deleted_at = now(), deleted_by = $2 where id = $1", [gone, w.ownerA.userId]);
    } finally { await c0.query("reset session_replication_role"); c0.release(); }
    expect(await attempt(w.ownerA, (c) => insertFix(c, line({ project_id: gone })))).toMatch(/^23503/);
  });

  it("refuses values out of bounds", async () => {
    const bad: Array<[string, (c: import("pg").PoolClient) => Promise<unknown>]> = [
      ["minutes 0", (c) => insertFix(c, line({ minutes: 0 }))],
      ["minutes 1000", (c) => insertFix(c, line({ minutes: 1000 }))],
      ["what empty", (c) => insertFix(c, line({ what: "" }))],
      ["what 301", (c) => insertFix(c, line({ what: "x".repeat(301) }))],
      ["label 301", (c) => insertFix(c, line({ document_label: "x".repeat(301) }))],
      ["no document", (c) => insertFix(c, line({ document_id: null }))],
      ["a line with a reason", (c) => insertFix(c, line({ reason: "why" }))],
      ["baseline -1", (c) => insertBaseline(c, { fixes: -1 })],
      ["baseline 10000", (c) => insertBaseline(c, { roof: 10000 })],
      ["figure", (c) => insertReview(c, { figure: "other" })],
      ["result", (c) => insertReview(c, { result: "maybe" })],
      ["who empty", (c) => insertReview(c, { who: "" })],
      ["who 121", (c) => insertReview(c, { who: "x".repeat(121) })],
      ["note 501", (c) => insertReview(c, { note: "x".repeat(501) })],
      ["no day", (c) => insertReview(c, { day: null })],
      ["a day after today", (c) => insertReview(c, { day: "2999-01-01" })],
    ];
    for (const [name, fn] of bad) expect(await attempt(w.ownerA, fn), name).not.toBe("no error");
    // the edges are accepted
    for (const fn of [
      (c: import("pg").PoolClient) => insertFix(c, line({ minutes: 1, what: "x" })),
      (c: import("pg").PoolClient) => insertFix(c, line({ minutes: 999, what: "x".repeat(300) })),
      (c: import("pg").PoolClient) => insertBaseline(c, { fixes: 0, arrive: 0, roof: 0, office: 0, photos: 0 }),
      (c: import("pg").PoolClient) => insertBaseline(c, { fixes: 9999, arrive: 9999, roof: 9999, office: 9999, photos: 9999 }),
      (c: import("pg").PoolClient) => insertReview(c, { who: "x".repeat(120), note: "x".repeat(500) }),
    ]) expect(await attempt(w.ownerA, fn)).toBe("no error");
  });

  it("refuses an idempotency key used twice in a company", async () => {
    const key = k("dup");
    await asMember(w, w.ownerA, async (c) => {
      const sql = `insert into pilot_baseline (company_id, fixes, arrive_minutes, roof_minutes, office_minutes, photos_documents, idempotency_key, request_sha256) values (app_company_id(), 1, 1, 1, 1, 1, $1, $2)`;
      await c.query("savepoint s");
      await c.query(sql, [key, SHA]);
      await c.query("release savepoint s");
      expect(await attemptWithMessage(c, sql, [key, SHA])).toMatch(/^23505/);
    });
  });

  describe("withdrawals", () => {
    const withdraw = (id: string, over: Record<string, unknown> = {}) => ({ project_id: projectA, withdraws_id: id, reason: "Logged on the wrong job", ...over });
    it("accepts one withdrawal of a line and refuses a second, a withdrawal of a withdrawal, another job's line, a missing line and a thin reason", async () => {
      await asMember(w, w.ownerA, async (c) => {
        const lineId = (await insertFix(c, line())).rows[0].id as string;
        const other = (await insertFix(c, line())).rows[0].id as string;
        const second = (await newProject(w, w.ownerA, "4 Pilot Records Rd")).projectId;
        expect(await attemptWithMessage(c, () => insertFix(c, withdraw(lineId)))).toBe("no error");
        const wid = (await insertFix(c, withdraw(lineId))).rows[0].id as string;
        expect(await attemptWithMessage(c, () => insertFix(c, withdraw(lineId)))).toMatch(/^23505: a fix line is withdrawn at most once/);
        expect(await attemptWithMessage(c, () => insertFix(c, withdraw(wid)))).toMatch(/^23514: a withdrawal cannot be withdrawn/);
        expect(await attemptWithMessage(c, () => insertFix(c, withdraw(other, { project_id: second })))).toMatch(/^23514: a withdrawal is on the job/);
        expect(await attemptWithMessage(c, () => insertFix(c, withdraw(randomUUID())))).toMatch(/^23503/);
        expect(await attemptWithMessage(c, () => insertFix(c, withdraw(other, { reason: "" })))).toMatch(/^23514/);
        expect(await attemptWithMessage(c, () => insertFix(c, withdraw(other, { reason: "x".repeat(301) })))).toMatch(/^23514/);
        expect(await attemptWithMessage(c, () => insertFix(c, withdraw(other, { what: "text", minutes: 5 })))).toMatch(/^23514/);
      });
    });
    it("refuses a withdrawal of another company's line", async () => {
      const b = await asMember(w, w.ownerB, async (c) => (await insertFix(c, line({ project_id: projectB }))).rows[0].id as string);
      expect(await attempt(w.ownerA, (c) => insertFix(c, withdraw(b)))).toMatch(/^23503/);
    });
  });
});
