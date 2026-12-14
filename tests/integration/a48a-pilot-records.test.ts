import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { BASELINE_FIELDS, REVIEW_FIGURES, REVIEW_RESULTS, SIGNED_DOCUMENT_KINDS } from "../../packages/domain/src/reports";
import { attemptWithMessage } from "./agreement-helpers";
import { createWorld, hasDatabase, type Member, newProject, type World } from "./helpers";
import { executedAt, invoice, pay, paymentApiWorld, postSchedule, settled, today } from "./payment-api-helpers";
import { asMember } from "./payment-sql-helpers";
import { key } from "./quote-helpers";
import { approvedChange, preparedChange } from "./t15-api-helpers";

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
    // the review day is "not after today" in the company's zone: today passes, tomorrow does not
    const day = async (c: import("pg").PoolClient, plus: number) =>
      (await c.query<{ d: string }>("select to_char((now() at time zone c.time_zone)::date + $1::int, 'YYYY-MM-DD') as d from company c where c.id = app_company_id()", [plus])).rows[0]!.d;
    const todayDay = await asMember(w, w.ownerA, (c) => day(c, 0));
    const tomorrowDay = await asMember(w, w.ownerA, (c) => day(c, 1));
    expect(await attempt(w.ownerA, (c) => insertReview(c, { day: tomorrowDay })), "tomorrow in the company zone").toMatch(/^23514/);
    for (const fn of [
      (c: import("pg").PoolClient) => insertReview(c, { day: todayDay }),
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

// ---------- the routes ----------

const AMOUNT_KEY = new RegExp(/const AMOUNT_KEY = \/(.*)\/i;/.exec(readFileSync(new URL("../../server/job-scope.ts", import.meta.url), "utf8"))![1]!, "i");
const COMPANY_TOTAL_KEY = new RegExp(/export const COMPANY_TOTAL_KEY = \/(.*)\/i;/.exec(readFileSync(new URL("../../server/visibility.ts", import.meta.url), "utf8"))![1]!, "i");
const keysIn = (v: unknown, out: string[] = []): string[] => {
  if (Array.isArray(v)) v.forEach((x) => keysIn(x, out));
  else if (v && typeof v === "object") for (const [key, x] of Object.entries(v)) { out.push(key); keysIn(x, out); }
  return out;
};

describe.skipIf(!hasDatabase)("A48a part 2: pilot record routes", () => {
  let w: World;
  let pm: Member;
  let gc: Member;
  let jobA = "";
  let jobOther = "";
  let docA = "";
  let docAKind = "";
  let docALabel = "";
  let docOther = "";
  let signedOther = "";
  let fileA = "";
  let workOrderA = "";
  const get = (m: Member | null, path: string) => w.request(m, "GET", `/api/pilot/${path}`);
  const post = (m: Member | null, path: string, body: unknown = {}) => w.request(m, "POST", `/api/pilot/${path}`, body);
  const fileDoc = (projectId: string) =>
    asMember(w, w.ownerA, async (c) =>
      (await c.query<{ id: string }>(
        `insert into job_document (company_id, project_id, kind, blob_key, sha256, media_type, byte_size, idempotency_key, request_sha256)
         values (app_company_id(), $1, 'other', $2, $3, 'application/pdf', 1000, $4, $3) returning id`,
        [projectId, `blob/${k("b")}`, SHA, k("doc")],
      )).rows[0]!.id);
  const fixBody = (over: Record<string, unknown> = {}) => ({ idempotencyKey: k("fix"), projectId: jobA, documentId: docA, what: "Wrong roof area on the quote", minutes: 20, ...over });
  const baselineBody = (over: Record<string, unknown> = {}) => ({ idempotencyKey: k("bl"), fixes: 3, arriveMinutes: 200, roofMinutes: 310, officeMinutes: 80, photosDocuments: 35, ...over });
  const reviewBody = (over: Record<string, unknown> = {}) => ({ idempotencyKey: k("rv"), figure: "wipe", result: "passed", checkedOn: "2026-01-02", checkedBy: "Carson", ...over });
  const counts = async () => (await w.pool.query(
    "select (select count(*) from paperwork_fix)::int as f, (select count(*) from pilot_baseline)::int as b, (select count(*) from pilot_review_result)::int as r")).rows[0] as { f: number; b: number; r: number };

  beforeAll(async () => {
    w = await paymentApiWorld("a48a2r");
    pm = await w.addMember(w.companyA, "project_manager", "pm-a48a2r@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc-a48a2r@company-a.test");
    // a job with a signed agreement (its quote, agreement and execution record are on its document list), a file and a work order
    jobA = (await executedAt(w, "10000.00")).projectId;
    jobOther = (await newProject(w, w.ownerA, "11 Pilot Routes Rd")).projectId;
    fileA = await fileDoc(jobA);
    docOther = await fileDoc(jobOther);
    // another job with a signed agreement of its own: only the project filter keeps its document from jobA's fix line
    const jobSigned = (await executedAt(w, "8000.00")).projectId;
    signedOther = ((await w.request(w.ownerA, "GET", `/api/projects/${jobSigned}/documents`)).body.documents as Array<{ id: string; kind: string }>).find((d) => d.kind === "agreement")!.id;
    expect((await w.request(w.ownerA, "POST", `/api/projects/${jobA}/work-orders`, { idempotencyKey: key("wo"), expectedHeadWorkOrderId: null, notes: ["Tarp the porch."] })).status).toBe(201);
    // a richer list: a change order, and the payment papers (a deposit's receipt, an invoice and a credit memo), as the document list test seeds them
    const agreementId = (await w.pool.query<{ id: string }>("select id from agreement where project_id = $1", [jobA])).rows[0]!.id;
    const change = await preparedChange(w, w.ownerA, jobA);
    await approvedChange(w, change.version.id);
    expect((await postSchedule(w, agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" })).status).toBe(201);
    expect((await pay(w, agreementId, settled("3000.00", "deposit", await today(w)))).status).toBe(201);
    const inv = await invoice(w, agreementId, "progress");
    expect(inv.status, JSON.stringify(inv.body)).toBe(201);
    const memo = await w.request(w.ownerA, "POST", `/api/payment-documents/${inv.body.document.id}/credit-memos`, { idempotencyKey: key("memo"), amount: "100.00", reason: "Synthetic goodwill" });
    expect(memo.status, JSON.stringify(memo.body)).toBe(201);
    // the closeout papers (Carson, 2026-12-14: the completion certificate and the warranty count as fix kinds), seeded as the A32 document test seeds them
    const permit = await w.request(w.ownerA, "POST", `/api/projects/${jobA}/permits`, {
      idempotencyKey: key("permit"), expectedCurrentPermitId: null, permitRequired: "yes", status: "pulled", permitNumber: "SYN-PERMIT-48",
      inspections: [{ name: "Final", on: "2026-11-02", result: "passed", note: "Synthetic note" }],
    });
    expect(permit.status, JSON.stringify(permit.body)).toBe(201);
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 7), Buffer.from([0xff, 0xd9])]);
    for (const kind of ["inspection_document", "receipt"]) {
      const up = await w.send(w.ownerA, "POST", `/api/projects/${jobA}/job-documents`, jpeg, { "x-rooftec-kind": kind, "x-rooftec-idempotency-key": key("jdoc"), "content-type": "image/jpeg" });
      expect(up.status, JSON.stringify(up.body)).toBe(201);
    }
    for (const stage of ["before_work", "decking_repairs", "underlayment_flashing", "finished_cleanup"]) {
      const id = randomUUID();
      const ev = await w.pool.query<{ id: string }>("insert into evidence (company_id, kind, capability_mode, subject_table, subject_id) values ($1, 'photo', 'manual', 'photo', $2) returning id", [w.companyA, id]);
      await w.pool.query(
        `insert into photo (id, company_id, project_id, stage, captured_by, captured_at, mime, size_bytes, sha256, bytes_received, state, blob_key, evidence_id, uploaded_by, synced_at)
         values ($1, $2, $3, $4, $5, now(), 'image/jpeg', 10, $6, 10, 'synced', $7, $8, $5, now())`,
        [id, w.companyA, jobA, stage, w.crewA.userId, createHash("sha256").update(id).digest("hex"), `blob/${id}`, ev.rows[0]!.id],
      );
    }
    const day = await today(w);
    expect((await w.request(w.ownerA, "POST", `/api/projects/${jobA}/completion`, { idempotencyKey: key("phys"), kind: "physical", completedOn: day })).status).toBe(201);
    const cert = await w.request(w.ownerA, "POST", `/api/projects/${jobA}/closeout-documents`, { idempotencyKey: key("cdoc"), kind: "completion_certificate" });
    expect(cert.status, JSON.stringify(cert.body)).toBe(201);
    const co = await w.request(w.ownerA, "GET", "/api/company");
    expect((await w.request(w.ownerA, "PATCH", "/api/company", { name: co.body.name, revision: co.body.revision, laborWarrantyYears: 7 })).status).toBe(200);
    expect((await w.request(w.ownerA, "POST", `/api/projects/${jobA}/warranty-records`, { idempotencyKey: key("war"), product: "Synthetic Shingle", color: "Charcoal", startsOn: day })).status).toBe(201);
    const war = await w.request(w.ownerA, "POST", `/api/projects/${jobA}/closeout-documents`, { idempotencyKey: key("cdoc"), kind: "warranty" });
    expect(war.status, JSON.stringify(war.body)).toBe(201);
    const listed = (await w.request(w.ownerA, "GET", `/api/projects/${jobA}/documents`)).body.documents as Array<{ id: string; kind: string; title: string }>;
    const agreement = listed.find((d) => d.kind === "agreement")!;
    docA = agreement.id;
    docAKind = agreement.kind;
    docALabel = agreement.title;
    workOrderA = listed.find((d) => d.kind === "work_order")!.id;
  }, 120_000);
  afterAll(async () => w?.close());

  it("every role but the Owner/Admin is refused on every route before anything is read or written, a stored Reports Read too", async () => {
    const routes: Array<[string, string, unknown]> = [
      ["GET", "fixes", undefined], ["GET", "baseline", undefined], ["GET", "reviews", undefined],
      ["POST", "fixes", fixBody()], ["POST", "baseline", baselineBody()], ["POST", "reviews", reviewBody()],
      ["POST", "fixes/withdraw", { idempotencyKey: k("wd"), fixId: randomUUID(), reason: "x" }],
      ["POST", "fixes/withdraw", {}],
      ["POST", "fixes", {}], ["POST", "baseline", {}], ["POST", "reviews", {}],
    ];
    const before = await counts();
    const hit = async (m: Member) => {
      for (const [method, path, body] of routes) {
        const r = await w.request(m, method, `/api/pilot/${path}`, body);
        expect([r.status, r.body.error], `${m.email} ${method} ${path}`).toEqual([403, "forbidden"]);
      }
    };
    for (const m of [pm, w.estimatorA, gc, w.crewA]) await hit(m);
    for (const m of [pm, w.estimatorA, gc]) {
      const set = await w.request(w.ownerA, "POST", "/api/permissions/members", { membershipId: m.membershipId, area: "reports", level: "read" });
      expect(set.status, JSON.stringify(set.body)).toBe(201);
      await hit(m);
    }
    expect((await get(null, "fixes")).status).toBe(401);
    expect(await counts()).toEqual(before);
  });

  it("an empty-body POST is 400 and writes nothing", async () => {
    const before = await counts();
    for (const path of ["fixes", "baseline", "reviews", "fixes/withdraw"]) {
      const r = await post(w.ownerA, path, {});
      expect(r.status, path).toBe(400);
    }
    expect(await counts()).toEqual(before);
  });

  it("refuses a View-as POST (read only)", async () => {
    const lineId = (await post(w.ownerA, "fixes", fixBody({ what: "A line to name" }))).body.fix.id as string; // written before View-as turns on
    const as = await w.request(w.ownerA, "POST", "/api/view-as", { membershipId: pm.membershipId });
    expect(as.status, JSON.stringify(as.body)).toBeLessThan(300);
    try {
      const before = await counts();
      for (const [path, body] of [["fixes", fixBody()], ["baseline", baselineBody()], ["reviews", reviewBody()], ["fixes/withdraw", { idempotencyKey: k("wd"), fixId: lineId, reason: "Logged on the wrong job" }]] as const) {
        const r = await post(w.ownerA, path, body);
        expect([r.status, r.body.message], path).toEqual([403, expect.stringMatching(/read only/)]);
      }
      expect(await counts()).toEqual(before);
    } finally {
      await w.request(w.ownerA, "DELETE", "/api/view-as");
    }
  });

  it("logs a fix line with the document's kind, id and label as the job's list gives them, and replays by key", async () => {
    const body = fixBody();
    const r = await post(w.ownerA, "fixes", body);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.fix).toMatchObject({ kind: "line", jobId: jobA, withdrawsId: null, what: "Wrong roof area on the quote", minutes: 20, reason: null });
    expect(r.body.fix.document).toEqual({ kind: docAKind, id: docA, label: docALabel });
    expect(docAKind).toBe("agreement");
    const again = await post(w.ownerA, "fixes", body);
    expect([again.status, again.body.replayed, again.body.fix.id]).toEqual([200, true, r.body.fix.id]);
    expect(await post(w.ownerA, "fixes", { ...body, minutes: 21 })).toMatchObject({ status: 409, body: { error: "key_reused" } });
    expect(await post(w.ownerA, "fixes", { ...body, what: "Other words" })).toMatchObject({ status: 409, body: { error: "key_reused" } });
    expect((await w.pool.query("select 1 from paperwork_fix where idempotency_key = $1", [body.idempotencyKey])).rowCount).toBe(1);
  });

  it("refuses a document from another job, a missing job, bad values and a short key, and writes nothing", async () => {
    const before = await counts();
    const other = await post(w.ownerA, "fixes", fixBody({ documentId: docOther }));
    expect([other.status, other.body.error, other.body.field]).toEqual([400, "invalid", "documentId"]);
    const signed = await post(w.ownerA, "fixes", fixBody({ documentId: signedOther }));
    expect([signed.status, signed.body.error, signed.body.field], JSON.stringify(signed.body)).toEqual([400, "invalid", "documentId"]);
    expect((await post(w.ownerA, "fixes", fixBody({ documentId: randomUUID() }))).status).toBe(400);
    expect((await post(w.ownerA, "fixes", fixBody({ documentId: "nope" }))).status).toBe(400);
    expect((await post(w.ownerA, "fixes", fixBody({ projectId: randomUUID() }))).status).toBe(404);
    for (const over of [{ minutes: 0 }, { minutes: 1000 }, { minutes: 1.5 }, { what: "" }, { what: "x".repeat(301) }, { idempotencyKey: "short" }, { projectId: undefined }]) {
      expect((await post(w.ownerA, "fixes", fixBody(over))).status, JSON.stringify(over)).toBe(400);
    }
    expect(await counts()).toEqual(before);
  });

  it("refuses a document that is not a signed paper of the job: an uploaded file, an internal print", async () => {
    const before = await counts();
    for (const [name, documentId] of [["job file", fileA], ["work order", workOrderA]] as const) {
      const r = await post(w.ownerA, "fixes", fixBody({ documentId }));
      expect([r.status, r.body.error, r.body.field], name).toEqual([400, "invalid", "documentId"]);
      expect(r.body.message, name).toMatch(/signed/i);
    }
    expect(await counts()).toEqual(before);
  });

  it("takes every signed kind the job lists and refuses every other kind, by the document's kind", async () => {
    const listed = (await w.request(w.ownerA, "GET", `/api/projects/${jobA}/documents`)).body.documents as Array<{ id: string; kind: string; title: string }>;
    const kinds = new Set(listed.map((d) => d.kind));
    // the list is rich enough to mean something: it holds a quote and a payment paper, and every signed kind
    for (const kind of ["quote", "agreement", "change_order", "cancellation_notice", "execution_record", "certificate", "warranty", "invoice", "receipt", "credit_memo", "work_order", "job_file"]) {
      expect(kinds.has(kind), `the job lists a ${kind}`).toBe(true);
    }
    expect(SIGNED_DOCUMENT_KINDS.filter((kind) => !kinds.has(kind))).toEqual([]);
    for (const d of listed) {
      const before = await counts();
      const r = await post(w.ownerA, "fixes", fixBody({ documentId: d.id, what: `On the ${d.kind}` }));
      if (SIGNED_DOCUMENT_KINDS.includes(d.kind)) {
        expect(r.status, `${d.kind}: ${JSON.stringify(r.body)}`).toBe(201);
        expect(r.body.fix.document, d.kind).toEqual({ kind: d.kind, id: d.id, label: d.title });
        expect((await counts()).f, d.kind).toBe(before.f + 1);
      } else {
        expect([r.status, r.body.error, r.body.field], d.kind).toEqual([400, "invalid", "documentId"]);
        expect(await counts(), d.kind).toEqual(before);
      }
    }
  });

  it("a withdrawal takes the line out of lines and the count, keeps it in the history, and is allowed once", async () => {
    const mk = async (what: string, minutes: number) => (await post(w.ownerA, "fixes", fixBody({ what, minutes }))).body.fix.id as string;
    const before = (await get(w.ownerA, "fixes")).body;
    const id = await mk("To be withdrawn", 7);
    const mid = (await get(w.ownerA, "fixes")).body;
    expect([mid.count, mid.minutes]).toEqual([before.count + 1, before.minutes + 7]);
    const wd = { idempotencyKey: k("wd"), reason: "Logged on the wrong job" };
    const r = await post(w.ownerA, "fixes/withdraw", { ...wd, fixId: id });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.fix).toMatchObject({ kind: "withdrawal", withdrawsId: id, reason: "Logged on the wrong job", document: null, minutes: null });
    const after = (await get(w.ownerA, "fixes")).body;
    expect([after.count, after.minutes]).toEqual([before.count, before.minutes]);
    expect(after.lines.some((l: { id: string }) => l.id === id)).toBe(false);
    expect(after.lines.some((l: { kind: string }) => l.kind === "withdrawal")).toBe(false);
    expect(after.history.some((l: { id: string }) => l.id === id)).toBe(true);
    expect(after.history.some((l: { id: string }) => l.id === r.body.fix.id)).toBe(true);
    // replay, reuse, a second withdrawal, a withdrawal of a withdrawal, a missing line, a thin reason
    expect((await post(w.ownerA, "fixes/withdraw", { ...wd, fixId: id })).body.replayed).toBe(true);
    expect((await post(w.ownerA, "fixes/withdraw", { fixId: id, ...wd, reason: "Different" })).body.error).toBe("key_reused");
    expect(await post(w.ownerA, "fixes/withdraw", { fixId: id, idempotencyKey: k("wd"), reason: "Again" })).toMatchObject({ status: 409, body: { error: "already_withdrawn" } });
    expect(await post(w.ownerA, "fixes/withdraw", { fixId: r.body.fix.id, idempotencyKey: k("wd"), reason: "Again" })).toMatchObject({ status: 409, body: { error: "not_a_line" } });
    expect((await post(w.ownerA, "fixes/withdraw", { fixId: randomUUID(), idempotencyKey: k("wd"), reason: "x" })).status).toBe(404);
    const other = await mk("Another", 3);
    expect((await post(w.ownerA, "fixes/withdraw", { fixId: other, idempotencyKey: k("wd"), reason: " " })).status).toBe(400);
    expect((await get(w.ownerA, "fixes")).body.lines.some((l: { id: string }) => l.id === other)).toBe(true);
  });

  it("leaves a deleted job's lines out of the read (they stay in the table)", async () => {
    const gone = (await executedAt(w, "9000.00")).projectId;
    const doc = ((await w.request(w.ownerA, "GET", `/api/projects/${gone}/documents`)).body.documents as Array<{ id: string; kind: string }>).find((d) => d.kind === "agreement")!.id;
    const fix = await post(w.ownerA, "fixes", fixBody({ projectId: gone, documentId: doc, what: "On a job to be deleted" }));
    expect(fix.status, JSON.stringify(fix.body)).toBe(201);
    expect((await get(w.ownerA, "fixes")).body.lines.some((l: { id: string }) => l.id === fix.body.fix.id)).toBe(true);
    // an executed job cannot be retired through the routes, so the job is marked retired and deleted as the database test does
    const c0 = await w.pool.connect();
    try {
      await c0.query("set session_replication_role = replica");
      await c0.query("update project set status = 'retired', retirement_reason = 'no_response', retired_at = now(), deleted_at = now(), deleted_by = $2 where id = $1", [gone, w.ownerA.userId]);
    } finally { await c0.query("reset session_replication_role"); c0.release(); }
    const read = (await get(w.ownerA, "fixes")).body;
    expect(read.lines.some((l: { id: string }) => l.id === fix.body.fix.id)).toBe(false);
    expect(read.history.some((l: { id: string }) => l.id === fix.body.fix.id)).toBe(false);
    expect((await w.pool.query("select 1 from paperwork_fix where id = $1", [fix.body.fix.id])).rowCount).toBe(1);
    // and no new line goes on a deleted job, nor a withdrawal of its line
    expect((await post(w.ownerA, "fixes", fixBody({ projectId: gone, documentId: doc }))).status).toBe(404);
    expect((await post(w.ownerA, "fixes/withdraw", { fixId: fix.body.fix.id, idempotencyKey: k("wd"), reason: "x" })).status).toBe(404);
    // purging a bare job that carries a fix line is refused, naming the fix line (the line is put in directly: a bare job lists no signed paper)
    const bare = (await newProject(w, w.ownerA, "12 Pilot Routes Rd")).projectId;
    await asMember(w, w.ownerA, (c) => c.query(
      `insert into paperwork_fix (company_id, project_id, document_kind, document_id, document_label, what, minutes, idempotency_key, request_sha256)
       values (app_company_id(), $1, 'quote', $2, 'Quote v1', 'On a job to be purged', 5, $3, $4)`, [bare, randomUUID(), k("fix"), SHA]));
    const c1 = await w.pool.connect();
    try {
      await c1.query("set session_replication_role = replica");
      await c1.query("update project set status = 'retired', retirement_reason = 'no_response', retired_at = now(), deleted_at = now(), deleted_by = $2 where id = $1", [bare, w.ownerA.userId]);
    } finally { await c1.query("reset session_replication_role"); c1.release(); }
    const purge = await w.request(w.ownerA, "POST", `/api/index/jobs/${bare}/purge`, { idempotencyKey: k("purge"), jobNumber: `P-${(await w.pool.query("select job_number from project where id = $1", [bare])).rows[0].job_number}` });
    expect([purge.status, purge.body.error, purge.body.reasons], JSON.stringify(purge.body)).toEqual([409, "purge_refused", ["other records"]]);
    expect((await w.pool.query("select 1 from project where id = $1", [bare])).rowCount).toBe(1);
  });

  it("the baseline: current is the latest row, earlier rows stay, replay and key_reused, all five required", async () => {
    expect((await get(w.ownerA, "baseline")).body).toEqual({ current: null, history: [] });
    const first = baselineBody();
    const r1 = await post(w.ownerA, "baseline", first);
    expect(r1.status, JSON.stringify(r1.body)).toBe(201);
    expect(r1.body.baseline).toMatchObject({ fixes: 3, arriveMinutes: 200, roofMinutes: 310, officeMinutes: 80, photosDocuments: 35 });
    const r2 = await post(w.ownerA, "baseline", baselineBody({ fixes: 1 }));
    expect(r2.status).toBe(201);
    const read = (await get(w.ownerA, "baseline")).body;
    expect(read.current.id).toBe(r2.body.baseline.id);
    expect(read.history.map((h: { id: string }) => h.id)).toEqual([r2.body.baseline.id, r1.body.baseline.id]);
    expect((await post(w.ownerA, "baseline", first)).body).toMatchObject({ replayed: true, baseline: { id: r1.body.baseline.id } });
    expect((await post(w.ownerA, "baseline", { ...first, fixes: 4 })).body.error).toBe("key_reused");
    const n = (await counts()).b;
    for (const f of BASELINE_FIELDS) {
      const b = baselineBody() as Record<string, unknown>;
      delete b[f];
      const r = await post(w.ownerA, "baseline", b);
      expect([r.status, r.body.field], f).toEqual([400, f]);
    }
    expect((await post(w.ownerA, "baseline", baselineBody({ roofMinutes: 10000 }))).status).toBe(400);
    expect((await post(w.ownerA, "baseline", baselineBody({ fixes: -1 }))).status).toBe(400);
    expect((await counts()).b).toBe(n);
    expect((await post(w.ownerA, "baseline", baselineBody({ fixes: 0, arriveMinutes: 0, roofMinutes: 0, officeMinutes: 0, photosDocuments: 0 }))).status).toBe(201);
  });

  it("the reviews: current per figure is the latest row, all five figures listed, history kept", async () => {
    const empty = (await get(w.ownerA, "reviews")).body;
    expect(empty.figures.map((f: { figure: string }) => f.figure)).toEqual([...REVIEW_FIGURES]);
    expect(empty.figures.every((f: { current: unknown }) => f.current === null)).toBe(true);
    const a = await post(w.ownerA, "reviews", reviewBody({ result: "not_passed", note: "  Photos faded  " }));
    expect(a.status, JSON.stringify(a.body)).toBe(201);
    expect(a.body.review).toMatchObject({ figure: "wipe", result: "not_passed", checkedOn: "2026-01-02", checkedBy: "Carson", note: "Photos faded" });
    const b = await post(w.ownerA, "reviews", reviewBody({ result: "passed", checkedOn: "2026-01-09" }));
    await post(w.ownerA, "reviews", reviewBody({ figure: "restore" }));
    const read = (await get(w.ownerA, "reviews")).body;
    expect(read.figures.find((f: { figure: string }) => f.figure === "wipe").current).toMatchObject({ id: b.body.review.id, result: "passed" });
    expect(read.figures.find((f: { figure: string }) => f.figure === "restore").current).not.toBeNull();
    expect(read.figures.find((f: { figure: string }) => f.figure === "export").current).toBeNull();
    expect(read.history.length).toBe(3);
    const same = reviewBody();
    const r1 = await post(w.ownerA, "reviews", same);
    expect((await post(w.ownerA, "reviews", same)).body).toMatchObject({ replayed: true, review: { id: r1.body.review.id } });
    expect((await post(w.ownerA, "reviews", { ...same, result: "not_passed" })).body.error).toBe("key_reused");
    const zoned = async (plus: number) => (await w.pool.query<{ d: string }>("select to_char((now() at time zone c.time_zone)::date + $1::int, 'YYYY-MM-DD') as d from company c where c.id = $2", [plus, w.companyA])).rows[0]!.d;
    const ok = await post(w.ownerA, "reviews", reviewBody({ checkedOn: await zoned(0) }));
    expect([ok.status, ok.body.review?.checkedOn], JSON.stringify(ok.body)).toEqual([201, await zoned(0)]);
    const late = await post(w.ownerA, "reviews", reviewBody({ checkedOn: await zoned(1) }));
    expect([late.status, late.body.field], JSON.stringify(late.body)).toEqual([400, "checkedOn"]);
    const n = (await counts()).r;
    for (const over of [{ figure: "other" }, { result: "maybe" }, { checkedOn: "2999-01-01" }, { checkedOn: "2026-02-30" }, { checkedOn: undefined }, { checkedBy: "" }, { checkedBy: "x".repeat(121) }, { note: "x".repeat(501) }]) {
      expect((await post(w.ownerA, "reviews", reviewBody(over))).status, JSON.stringify(over)).toBe(400);
    }
    expect((await counts()).r).toBe(n);
  });

  it("keeps each company to itself", async () => {
    const asB = await get(w.ownerB, "fixes");
    expect(asB.body).toMatchObject({ count: 0, lines: [], history: [] });
    expect((await get(w.ownerB, "baseline")).body).toEqual({ current: null, history: [] });
    expect((await get(w.ownerB, "reviews")).body.history).toEqual([]);
    const crossJob = await post(w.ownerB, "fixes", fixBody());
    expect(crossJob.status).toBe(404);
  });

  it("answers no key that carries an amount or a company total", async () => {
    for (const path of ["fixes", "baseline", "reviews"]) {
      const keys = keysIn((await get(w.ownerA, path)).body);
      expect(keys.length, path).toBeGreaterThan(0);
      expect(keys.filter((x) => AMOUNT_KEY.test(x) || COMPANY_TOTAL_KEY.test(x)), path).toEqual([]);
    }
    const written = [(await post(w.ownerA, "fixes", fixBody())).body, (await post(w.ownerA, "baseline", baselineBody())).body, (await post(w.ownerA, "reviews", reviewBody())).body];
    expect(keysIn(written).filter((x) => AMOUNT_KEY.test(x) || COMPANY_TOTAL_KEY.test(x))).toEqual([]);
  });

  it("the figure and result lists are the database's own (schema against list)", async () => {
    const def = async (table: string, column: string) => {
      const { rows } = await w.pool.query<{ def: string }>(
        "select pg_get_constraintdef(c.oid) as def from pg_constraint c where c.conrelid = $1::regclass and c.contype = 'c' and pg_get_constraintdef(c.oid) like $2",
        [table, `%${column} = ANY%`],
      );
      expect(rows.length, `${table}.${column}`).toBe(1);
      return [...rows[0]!.def.matchAll(/'([a-z_]+)'::text/g)].map((m) => m[1]!);
    };
    expect((await def("pilot_review_result", "figure")).sort()).toEqual([...REVIEW_FIGURES].sort());
    expect((await def("pilot_review_result", "result")).sort()).toEqual([...REVIEW_RESULTS].sort());
    const cols = (await w.pool.query<{ column_name: string }>("select column_name from information_schema.columns where table_name = 'pilot_baseline' and column_name like '%minutes' or column_name in ('fixes', 'photos_documents') and table_name = 'pilot_baseline'")).rows.map((r) => r.column_name);
    const camel = (s: string) => s.replace(/_([a-z])/g, (_m, ch: string) => ch.toUpperCase());
    expect(cols.map(camel).sort()).toEqual([...BASELINE_FIELDS].sort());
  });
});
