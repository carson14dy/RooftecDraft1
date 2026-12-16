import { createHash, randomUUID } from "node:crypto";

import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { withTenant } from "../../server/db";
import { writeChangeSchedule } from "../../server/payment-ledger";
import { attemptWithMessage, backdateExecution, readyToExecute, sha256 } from "./agreement-helpers";
import { hasDatabase, type Member, type World } from "./helpers";
import { executedAt, invoice, pay, paymentApiWorld, postSchedule, settled, today, type ExecutedAt } from "./payment-api-helpers";
import { asMember } from "./payment-sql-helpers";
import { key } from "./quote-helpers";
import { acceptChange, md5Rows, rawApproveChange, rawChangeVersion } from "./t15-sql-helpers";

// T15 (C.5, C.6, N18-12): closeout and callbacks at the database layer, migration 032. Raw SQL as rooftec_app through
// the signed tenant context. Physical completion, paperwork and closed are three independent records; paid is computed
// from the ledger (credit memos count), never stored; a callback is work on the original contract. Synthetic values only.

const STAGES = ["before_work", "decking_repairs", "underlayment_flashing", "finished_cleanup"] as const;
const PDF = Buffer.from("%PDF-1.4\n% synthetic closeout document\n", "latin1");
const CERT = "rooftec.completion-certificate/1";
const WARR = "rooftec.warranty/1";
const hash = sha256("synthetic-request");
const PDF_SHA = createHash("sha256").update(PDF).digest("hex");
const NEW_TABLES = ["punch_item", "closeout_check", "completion_record", "closeout_document", "warranty_record"] as const;

describe.skipIf(!hasDatabase)("T15: closeout and callbacks in SQL (migration 032)", () => {
  let w: World;
  const k = () => `close-${randomUUID()}`;
  const owner = <T>(fn: (c: pg.PoolClient) => Promise<T>) => asMember(w, w.ownerA, fn);
  const tryAs = (m: Member, sql: string, params: unknown[]) => asMember(w, m, (c) => attemptWithMessage(c, sql, params));
  const tryOwner = (sql: string, params: unknown[]) => tryAs(w.ownerA, sql, params);

  /** A synced (or pending) photo of a stage, written as the database owner the way the upload route's result looks. */
  async function addPhoto(projectId: string, stage: string, state: "synced" | "pending" = "synced"): Promise<string> {
    const id = randomUUID();
    if (state === "pending") {
      await w.pool.query(
        `insert into photo (id, company_id, project_id, stage, captured_by, captured_at, mime, size_bytes, sha256) values ($1, $2, $3, $4, $5, now(), 'image/jpeg', 10, $6)`,
        [id, w.companyA, projectId, stage, w.crewA.userId, sha256(id)],
      );
      return id;
    }
    const ev = await w.pool.query<{ id: string }>(
      "insert into evidence (company_id, kind, capability_mode, subject_table, subject_id) values ($1, 'photo', 'manual', 'photo', $2) returning id",
      [w.companyA, id],
    );
    await w.pool.query(
      `insert into photo (id, company_id, project_id, stage, captured_by, captured_at, mime, size_bytes, sha256, bytes_received, state, blob_key, evidence_id, uploaded_by, synced_at)
       values ($1, $2, $3, $4, $5, now(), 'image/jpeg', 10, $6, 10, 'synced', $7, $8, $5, now())`,
      [id, w.companyA, projectId, stage, w.crewA.userId, sha256(id), `blob/${id}`, ev.rows[0]!.id],
    );
    return id;
  }
  const allStages = async (projectId: string) => {
    for (const s of STAGES) await addPhoto(projectId, s);
  };

  const COMPLETION = "insert into completion_record (company_id, project_id, kind, idempotency_key, request_sha256, completed_on) values ($1, $2, $3, $4, $5, case when $3 = 'physical' then (select (now() at time zone c.time_zone)::date from company c where c.id = $1) end) returning id";
  const completion = (projectId: string, kind: string): [string, unknown[]] => [COMPLETION, [w.companyA, projectId, kind, k(), hash]];
  const tryCompletion = (projectId: string, kind: string, m: Member = w.ownerA) => {
    const [sql, p] = completion(projectId, kind);
    return tryAs(m, sql, p);
  };
  const record = async (projectId: string, kind: string) => {
    const [sql, p] = completion(projectId, kind);
    return owner(async (c) => (await c.query<{ id: string }>(sql, p)).rows[0]!.id);
  };
  const recordCount = async (projectId: string) =>
    (await w.pool.query<{ kind: string }>("select kind from completion_record where project_id = $1 order by kind", [projectId])).rows.map((r) => r.kind);

  const PUNCH = "insert into punch_item (company_id, project_id, text, status, photo_id, supersedes_id, idempotency_key, request_sha256) values ($1, $2, $3, $4, $5, $6, $7, $8) returning id";
  const punchParams = (o: { project: string; status?: string; text?: string; photo?: string | null; supersedes?: string | null }) => [
    w.companyA, o.project, o.text ?? "Synthetic: re-seal the vent boot", o.status ?? "open", o.photo ?? null, o.supersedes ?? null, k(), hash,
  ];
  const punch = (o: Parameters<typeof punchParams>[0]) => owner(async (c) => (await c.query<{ id: string }>(PUNCH, punchParams(o))).rows[0]!.id);
  const tryPunch = (o: Parameters<typeof punchParams>[0], m: Member = w.ownerA) => tryAs(m, PUNCH, punchParams(o));

  const DOC = `insert into closeout_document (company_id, project_id, agreement_id, kind, schema, contract_version_id, canonical_json, canonical_sha256, pdf, byte_size, sha256,
                                             number, number_unknown_reason, supersedes_id, idempotency_key, request_sha256)
               values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16) returning id`;
  interface DocOver {
    kind?: "completion_certificate" | "warranty";
    version?: string;
    json?: string;
    number?: string | null;
    supersedes?: string | null;
    agreementId?: string;
    projectId?: string;
  }
  /** The completion day the certificate prints: the project's current physical day (round 2: a certificate is current only while it prints it). */
  const headDay = async (projectId: string) => (await w.pool.query<{ d: string }>(`select to_char(r.completed_on, 'YYYY-MM-DD') d from completion_record r where r.project_id = $1 and r.kind = 'physical' and not exists (select 1 from completion_record n where n.supersedes_id = r.id)`, [projectId])).rows[0]?.d ?? null;
  const docParams = async (e: Pick<ExecutedAt, "agreementId" | "projectId" | "versionId">, o: DocOver = {}) => {
    const kind = o.kind ?? "completion_certificate";
    const schema = kind === "warranty" ? WARR : CERT;
    const json = o.json ?? JSON.stringify(kind === "warranty" ? { laborYears: 7, number: null, schema } : { number: null, physicalCompletionOn: await headDay(o.projectId ?? e.projectId), schema });
    const number = o.number ?? null;
    return [
      w.companyA, o.projectId ?? e.projectId, o.agreementId ?? e.agreementId, kind, schema, o.version ?? e.versionId, json, sha256(json), PDF, PDF.length, PDF_SHA,
      number, number === null ? "numbering format not set" : null, o.supersedes ?? null, k(), hash,
    ];
  };
  const tryDoc = async (e: Parameters<typeof docParams>[0], o: DocOver = {}, m: Member = w.ownerA) => tryAs(m, DOC, await docParams(e, o));
  const doc = async (e: Parameters<typeof docParams>[0], o: DocOver = {}) => {
    const params = await docParams(e, o);
    return owner(async (c) => (await c.query<{ id: string }>(DOC, params)).rows[0]!.id);
  };

  const WARRANTY = `insert into warranty_record (company_id, project_id, labor_years, manufacturer_registration_number, product, color, starts_on,
                                                 shift_code_document_id, receipt_document_id, registration_document_id, supersedes_id, idempotency_key, request_sha256)
                    values ($1, $2, $3, $4, $5, $6, $7::date, $8, $9, $10, $11, $12, $13) returning id`;
  interface WarrOver {
    years?: number | null;
    shift?: string | null;
    receipt?: string | null;
    registration?: string | null;
    supersedes?: string | null;
  }
  /** The company's years as they stand: the database holds a record to this value (the warranty record copies it). */
  const yearsNow = async () => (await w.pool.query<{ y: number | null }>("select labor_warranty_years as y from company where id = $1", [w.companyA])).rows[0]!.y;
  const warrParams = async (projectId: string, o: WarrOver = {}) => [
    w.companyA, projectId, o.years === undefined ? await yearsNow() : o.years, "SYN-REG-0001", "Synthetic Shingle", "Synthetic Gray", "2026-11-20",
    o.shift ?? null, o.receipt ?? null, o.registration ?? null, o.supersedes ?? null, k(), hash,
  ];
  const tryWarranty = async (projectId: string, o: WarrOver = {}, m: Member = w.ownerA) => tryAs(m, WARRANTY, await warrParams(projectId, o));
  const warranty = async (projectId: string, o: WarrOver = {}) => {
    const params = await warrParams(projectId, o);
    return owner(async (c) => (await c.query<{ id: string }>(WARRANTY, params)).rows[0]!.id);
  };

  const JOBDOC = `insert into job_document (company_id, project_id, kind, blob_key, sha256, media_type, byte_size, idempotency_key, request_sha256)
                  values ($1, $2, $3, $4, $5, 'image/jpeg', 1000, $6, $7) returning id`;
  const jobDoc = (projectId: string, kind = "warranty_registration") =>
    owner(async (c) => (await c.query<{ id: string }>(JOBDOC, [w.companyA, projectId, kind, `blob/${randomUUID()}`, hash, k(), hash])).rows[0]!.id);

  const CHECK = "insert into closeout_check (company_id, project_id, line_key, done, evidence_table, evidence_id, note, idempotency_key, request_sha256) values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id";
  const checkParams = (projectId: string, o: { line?: string; table?: string | null; id?: string | null } = {}) => [
    w.companyA, projectId, o.line ?? "cleanup", true, o.table === undefined ? null : o.table, o.id === undefined ? null : o.id, null, k(), hash,
  ];

  /** The company's settled money: schedule 3000 / 3000 / 4000 against a 10000.00 contract, then payments by installment. */
  async function schedule(e: ExecutedAt) {
    const r = await postSchedule(w, e.agreementId, { deposit: "3000.00", progress: "3000.00", final: "4000.00" });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
  }
  async function payTo(e: ExecutedAt, amounts: Array<[string, string]>) {
    const day = await today(w);
    for (const [installment, amount] of amounts) {
      const r = await pay(w, e.agreementId, settled(amount, installment, day));
      expect(r.status, JSON.stringify(r.body)).toBe(201);
    }
  }
  const paidNow = async (e: ExecutedAt) => owner(async (c) => (await c.query<{ p: boolean }>("select agreement_paid(app_company_id(), $1) as p", [e.agreementId])).rows[0]!.p);

  /** A job with every stage photo synced, no punch items, and physical completion recorded. */
  async function physicalJob(total = "10000.00") {
    const e = await executedAt(w, total);
    await setYears(7);
    await allStages(e.projectId);
    await record(e.projectId, "physical");
    return e;
  }
  /** The company's own labor warranty years, typed (a test input: no number is the company's default). */
  const setYears = (years: number | null) => w.pool.query("update company set labor_warranty_years = $2 where id = $1", [w.companyA, years]);
  const bothDocs = async (e: ExecutedAt) => {
    await setYears(7);
    await doc(e, { kind: "completion_certificate" });
    await doc(e, { kind: "warranty" });
  };
  const PERMIT = `insert into permit (company_id, project_id, permit_required, no_permit_reason, status, supersedes_id, idempotency_key, request_sha256)
                  values (app_company_id(), $1, $2, $3, $4, $5, $6, $7) returning id`;
  /** A permit record by hand: "no" with its reason, or "yes" at a status, superseding the current one when given. */
  const permitRow = (projectId: string, o: { required: "yes" | "no" | "unknown"; status?: string | null; supersedes?: string | null }) =>
    owner(async (c) =>
      (await c.query<{ id: string }>(PERMIT, [projectId, o.required, o.required === "no" ? "Synthetic: no permit on this job" : null, o.status ?? null, o.supersedes ?? null, k(), hash])).rows[0]!.id);
  /** The two gates besides money that closing reads (A12a): the company's years and a passed permit. */
  const closeGates = async (projectId: string) => {
    await setYears(7);
    await permitRow(projectId, { required: "no" });
  };

  const propertyOf = async (projectId: string) => (await w.pool.query<{ property_id: string }>("select property_id from project where id = $1", [projectId])).rows[0]!.property_id;
  const contractVersion = async (agreementId: string) =>
    (await w.pool.query<{ v: string }>("select agreement_contract_version(company_id, id) as v from agreement where id = $1", [agreementId])).rows[0]!.v;
  const PROJECT = `insert into project (company_id, property_id, work_type, idempotency_key, lead_source, accountable_user_id, next_action, next_action_due, callback_of_project_id, callback_of_version_id)
                   values ($1, $2, 'replacement', $3, 'phone_call', $4, 'Synthetic: callback visit', '2026-12-01', $5, $6) returning id`;
  const projectParams = (propertyId: string, original: string | null, version: string | null) => [w.companyA, propertyId, k(), w.ownerA.userId, original, version];
  const tryCallback = (propertyId: string, original: string, version: string | null, m: Member = w.ownerA) => tryAs(m, PROJECT, projectParams(propertyId, original, version));
  const callback = (e: ExecutedAt, version: string = e.versionId) =>
    propertyOf(e.projectId).then((prop) => owner(async (c) => (await c.query<{ id: string }>(PROJECT, projectParams(prop, e.projectId, version))).rows[0]!.id));

  beforeAll(async () => {
    w = await paymentApiWorld("t15close");
  }, 180_000);
  afterAll(async () => w?.close());

  describe("company setting", () => {
    it("1: labor_warranty_years is null until set, and is held to 1..99", async () => {
      expect((await w.pool.query("select labor_warranty_years from company where id = $1", [w.companyA])).rows[0].labor_warranty_years).toBeNull();
      for (const bad of [0, 100]) {
        expect(await tryOwner("update company set labor_warranty_years = $1 where id = $2", [bad, w.companyA])).toMatch(/^23514: /);
      }
      expect(await tryOwner("update company set labor_warranty_years = 10 where id = $1", [w.companyA])).toBe("no error");
      expect(await tryAs(w.crewA, "update company set labor_warranty_years = 10 where id = $1", [w.companyA])).toMatch(/^42501: /);
    });
  });

  describe("physical completion", () => {
    it("2: refused with a missing stage (the code names the first missing stage); a pending photo does not count", async () => {
      const e = await executedAt(w, "10000.00");
      expect(await tryCompletion(e.projectId, "physical")).toMatch(/^RT409: missing_stage_photo:before_work: /);
      await addPhoto(e.projectId, "before_work");
      await addPhoto(e.projectId, "underlayment_flashing");
      await addPhoto(e.projectId, "decking_repairs", "pending");
      expect(await tryCompletion(e.projectId, "physical")).toMatch(/^RT409: missing_stage_photo:decking_repairs: /);
      await addPhoto(e.projectId, "decking_repairs");
      expect(await tryCompletion(e.projectId, "physical")).toMatch(/^RT409: missing_stage_photo:finished_cleanup: /);
      expect(await recordCount(e.projectId)).toEqual([]);
    });

    it("3: refused with an open punch item (RT409 punch_open); allowed once the chain head is done; recorded once", async () => {
      const e = await executedAt(w, "10000.00");
      await allStages(e.projectId);
      const first = await punch({ project: e.projectId });
      expect(await tryCompletion(e.projectId, "physical")).toMatch(/^RT409: punch_open: /);
      const done = await punch({ project: e.projectId, status: "done", supersedes: first });
      expect(await tryCompletion(e.projectId, "physical", w.crewA)).toMatch(/^42501: /);
      expect(await tryCompletion(e.projectId, "physical")).toBe("no error");
      const id = await record(e.projectId, "physical");
      expect(id).toBeTruthy();
      expect(await tryCompletion(e.projectId, "physical")).toMatch(/^23505: /);
      expect(done).not.toBe(first);
    });
  });

  describe("punch list", () => {
    it("4: a later row supersedes the chain head, keeps the project, and a stale head is RT409 punch_moved", async () => {
      const e = await executedAt(w, "10000.00");
      const other = await executedAt(w, "10000.00");
      const first = await punch({ project: e.projectId });
      const second = await punch({ project: e.projectId, status: "done", supersedes: first });
      expect(await tryPunch({ project: e.projectId, supersedes: first })).toMatch(/^RT409: punch_moved: /);
      expect(await tryPunch({ project: other.projectId, supersedes: second })).toMatch(/^23514: /);
      expect(await tryPunch({ project: e.projectId, supersedes: randomUUID() })).toMatch(/^23503: /);
      expect(await tryPunch({ project: e.projectId, supersedes: second })).toBe("no error");
      const photoOther = await addPhoto(other.projectId, "before_work");
      expect(await tryPunch({ project: e.projectId, photo: photoOther })).toMatch(/^23514: /);
      const own = await addPhoto(e.projectId, "before_work");
      expect(await tryPunch({ project: e.projectId, photo: own })).toBe("no error");
      expect(await tryPunch({ project: e.projectId, text: "" })).toMatch(/^23514: /);
      expect(await tryPunch({ project: e.projectId, status: "closed" })).toMatch(/^23514: /);
    });

    it("5: Crew and Estimator are refused (42501)", async () => {
      const e = await executedAt(w, "10000.00");
      for (const m of [w.crewA, w.estimatorA]) expect(await tryPunch({ project: e.projectId }, m)).toMatch(/^42501: /);
    });
  });

  describe("closeout checks", () => {
    it("6: a check is a row; the evidence columns come as a pair; Crew and Estimator are refused", async () => {
      const e = await executedAt(w, "10000.00");
      expect(await tryOwner(CHECK, checkParams(e.projectId, { line: "stage_photos", table: "photo", id: randomUUID() }))).toBe("no error");
      expect(await tryOwner(CHECK, checkParams(e.projectId, { table: "photo" }))).toMatch(/^23514: /);
      expect(await tryOwner(CHECK, checkParams(e.projectId, { id: "x" }))).toMatch(/^23514: /);
      expect(await tryOwner(CHECK, checkParams(e.projectId, { line: "gutters" }))).toMatch(/^23514: /);
      for (const m of [w.crewA, w.estimatorA]) expect(await tryAs(m, CHECK, checkParams(e.projectId))).toMatch(/^42501: /);
      const id = await owner(async (c) => (await c.query<{ id: string }>(CHECK, checkParams(e.projectId))).rows[0]!.id);
      const row = (await w.pool.query("select created_by from closeout_check where id = $1", [id])).rows[0];
      expect(row.created_by).toBe(w.ownerA.userId);
    });
  });

  describe("closeout documents", () => {
    it("7: a certificate waits for physical completion; a warranty does not", async () => {
      const e = await executedAt(w, "10000.00");
      expect(await tryDoc(e, { kind: "completion_certificate" })).toMatch(/^RT409: physical_missing: /);
      expect(await tryDoc(e, { kind: "warranty" })).toBe("no error");
      await allStages(e.projectId);
      await record(e.projectId, "physical");
      expect(await tryDoc(e, { kind: "completion_certificate" })).toBe("no error");
    });

    it("8: the 018 backstop: a margin key, the word simulated, a constant ID or a money key is 42501 internal_figure", async () => {
      const e = await physicalJob();
      const body = (extra: string) => `{"number":null,"schema":"${CERT}",${extra}}`;
      for (const extra of ['"margin":1', '"note":"A Simulated roof"', '"note":"see MNY-7"', '"unitPrice":5', '"labor":5', '"reference":"x"', '"capabilityMode":"manual"', '"note":"CLK-9 unset"']) {
        expect(await tryDoc(e, { json: body(extra) }), extra).toMatch(/^42501: internal_figure: /);
      }
      expect(await tryDoc(e, { json: body('"note":"Re-roof complete"') })).toBe("no error");
    });

    it("9: a number is refused (NUM-1 unset), and the stored JSON must carry the schema and a null number", async () => {
      const e = await physicalJob();
      expect(await tryDoc(e, { number: "CC-0001" })).toMatch(/^42501: /);
      expect(await tryDoc(e, { json: `{"number":"CC-0001","schema":"${CERT}"}` })).toMatch(/^42501: /);
      expect(await tryDoc(e, { json: `{"number":null,"schema":"${WARR}"}` })).toMatch(/^42501: /);
      expect(await tryDoc(e, { json: '["not an object"]' })).toMatch(/^42501: /);
      expect(await tryDoc(e, { json: "not json" })).toMatch(/^23514: /);
    });

    it("10: the agreement must be the project's executed agreement; the version must be the contract's", async () => {
      const e = await physicalJob();
      const other = await executedAt(w, "10000.00");
      const unexecuted = await readyToExecute(w);
      expect(await tryDoc(e, { version: other.versionId })).toMatch(/^RT409: contract_version_moved: /);
      expect(await tryDoc(e, { agreementId: other.agreementId })).toMatch(/^23514: /);
      expect(await tryDoc({ agreementId: unexecuted.agreement.id, projectId: unexecuted.projectId, versionId: unexecuted.versionId })).toMatch(/^RT409: not_executed: /);
      expect(await tryDoc(e, { agreementId: randomUUID() })).toMatch(/^23503: /);
    });

    it("11: one chain per project and kind: a second row must supersede the head (RT409 document_moved)", async () => {
      const e = await physicalJob();
      const first = await doc(e);
      expect(await tryDoc(e)).toMatch(/^RT409: document_moved: /);
      expect(await tryDoc(e, { supersedes: randomUUID() })).toMatch(/^RT409: document_moved: /);
      const warranty = await doc(e, { kind: "warranty" });
      expect(await tryDoc(e, { supersedes: warranty })).toMatch(/^RT409: document_moved: /);
      const second = await doc(e, { supersedes: first });
      expect(await tryDoc(e, { supersedes: first })).toMatch(/^RT409: document_moved: /);
      expect(await tryDoc(e, { supersedes: second })).toBe("no error");
    });

    it("12: Crew and Estimator are refused (42501)", async () => {
      const e = await physicalJob();
      for (const m of [w.crewA, w.estimatorA]) expect(await tryDoc(e, {}, m)).toMatch(/^42501: /);
    });
  });

  describe("paperwork completion", () => {
    it("13: refused until both documents exist for the contract version (certificate_missing, then warranty_missing)", async () => {
      const e = await physicalJob();
      expect(await tryCompletion(e.projectId, "paperwork")).toMatch(/^RT409: certificate_missing: /);
      await doc(e, { kind: "warranty" });
      expect(await tryCompletion(e.projectId, "paperwork")).toMatch(/^RT409: certificate_missing: /);
      await doc(e, { kind: "completion_certificate" });
      expect(await tryCompletion(e.projectId, "paperwork", w.estimatorA)).toMatch(/^42501: /);
      expect(await tryCompletion(e.projectId, "paperwork")).toBe("no error");
      const other = await physicalJob();
      await doc(other, { kind: "completion_certificate" });
      expect(await tryCompletion(other.projectId, "paperwork")).toMatch(/^RT409: warranty_missing: /);
    });
  });

  describe("closed, and paid computed from the ledger (C.5)", () => {
    it("14: complete but unpaid is valid: both records stand and closed is RT409 not_paid; closed is allowed once collected covers the contract", async () => {
      const e = await physicalJob();
      await schedule(e);
      await payTo(e, [["deposit", "3000.00"]]);
      await bothDocs(e);
      await record(e.projectId, "paperwork");
      expect(await recordCount(e.projectId)).toEqual(["paperwork", "physical"]);
      expect(await paidNow(e)).toBe(false);
      expect(await tryCompletion(e.projectId, "closed")).toMatch(/^RT409: not_paid: /);
      expect(await recordCount(e.projectId)).toEqual(["paperwork", "physical"]);
      await payTo(e, [["progress", "3000.00"], ["final", "4000.00"]]);
      expect(await paidNow(e)).toBe(true);
      expect(await tryCompletion(e.projectId, "closed", w.crewA)).toMatch(/^42501: /);
      await closeGates(e.projectId);
      expect(await tryCompletion(e.projectId, "closed")).toBe("no error");
      await record(e.projectId, "closed");
      expect(await recordCount(e.projectId)).toEqual(["closed", "paperwork", "physical"]);
    });

    it("15: closed needs the physical record, then the paperwork record, in that order of codes", async () => {
      const e = await executedAt(w, "10000.00");
      await schedule(e);
      await payTo(e, [["deposit", "3000.00"], ["progress", "3000.00"], ["final", "4000.00"]]);
      expect(await tryCompletion(e.projectId, "closed")).toMatch(/^RT409: physical_missing: /);
      await allStages(e.projectId);
      await record(e.projectId, "physical");
      expect(await tryCompletion(e.projectId, "closed")).toMatch(/^RT409: paperwork_missing: /);
      await bothDocs(e);
      await record(e.projectId, "paperwork");
      await closeGates(e.projectId);
      expect(await tryCompletion(e.projectId, "closed")).toBe("no error");
    });

    it("16: a pending payment holds closed until a settled or failed row resolves it", async () => {
      const e = await physicalJob();
      await schedule(e);
      await payTo(e, [["deposit", "3000.00"], ["progress", "3000.00"], ["final", "4000.00"]]);
      await bothDocs(e);
      await record(e.projectId, "paperwork");
      const day = await today(w);
      const p = await pay(w, e.agreementId, { kind: "pending", amount: "100.00", installment: "final", payerType: "homeowner", occurredOn: day });
      expect(p.status, JSON.stringify(p.body)).toBe(201);
      expect(await paidNow(e)).toBe(false);
      expect(await tryCompletion(e.projectId, "closed")).toMatch(/^RT409: not_paid: /);
      const f = await pay(w, e.agreementId, { kind: "failed", amount: "100.00", relatesTo: p.body.payment.id, payerType: "homeowner", occurredOn: day });
      expect(f.status, JSON.stringify(f.body)).toBe(201);
      expect(await paidNow(e)).toBe(true);
      await closeGates(e.projectId);
      expect(await tryCompletion(e.projectId, "closed")).toBe("no error");
    });

    it("17: money held by a mortgagee holds closed until it is released", async () => {
      const e = await physicalJob();
      await schedule(e);
      await payTo(e, [["deposit", "3000.00"], ["progress", "3000.00"], ["final", "4000.00"]]);
      await bothDocs(e);
      await record(e.projectId, "paperwork");
      const day = await today(w);
      const held = await pay(w, e.agreementId, { kind: "held_by_mortgagee", amount: "100.00", installment: "final", payerType: "mortgagee", occurredOn: day });
      expect(held.status, JSON.stringify(held.body)).toBe(201);
      expect(await paidNow(e)).toBe(false);
      expect(await tryCompletion(e.projectId, "closed")).toMatch(/^RT409: not_paid: /);
      const rel = await pay(w, e.agreementId, { kind: "released_by_mortgagee", amount: "100.00", relatesTo: held.body.payment.id, payerType: "mortgagee", occurredOn: day });
      expect(rel.status, JSON.stringify(rel.body)).toBe(201);
      expect(await paidNow(e)).toBe(true);
      await closeGates(e.projectId);
      expect(await tryCompletion(e.projectId, "closed")).toBe("no error");
    });

    it("18: a credit memo counts toward paid (contract - credits - collected)", async () => {
      const e = await physicalJob();
      await schedule(e);
      const inv = await invoice(w, e.agreementId, "deposit");
      expect(inv.status, JSON.stringify(inv.body)).toBe(201);
      const memo = await w.request(w.ownerA, "POST", `/api/payment-documents/${inv.body.document.id}/credit-memos`, { idempotencyKey: key("memo"), amount: "500.00", reason: "Goodwill adjustment" });
      expect(memo.status, JSON.stringify(memo.body)).toBe(201);
      await bothDocs(e);
      await record(e.projectId, "paperwork");
      await payTo(e, [["deposit", "3000.00"], ["progress", "3000.00"], ["final", "3000.00"]]);
      expect(await paidNow(e)).toBe(false);
      expect(await tryCompletion(e.projectId, "closed")).toMatch(/^RT409: not_paid: /);
      await payTo(e, [["final", "500.00"]]);
      expect(await paidNow(e)).toBe(true);
    });

    it("19: a credit memo covers the last 500.00 without a payment for it", async () => {
      const e = await physicalJob();
      await schedule(e);
      const inv = await invoice(w, e.agreementId, "deposit");
      const memo = await w.request(w.ownerA, "POST", `/api/payment-documents/${inv.body.document.id}/credit-memos`, { idempotencyKey: key("memo"), amount: "500.00", reason: "Goodwill adjustment" });
      expect(memo.status, JSON.stringify(memo.body)).toBe(201);
      await payTo(e, [["deposit", "3000.00"], ["progress", "3000.00"], ["final", "3500.00"]]);
      await bothDocs(e);
      await record(e.projectId, "paperwork");
      expect(await paidNow(e)).toBe(true);
      await closeGates(e.projectId);
      expect(await tryCompletion(e.projectId, "closed")).toBe("no error");
    });
  });

  describe("A12a: the close gate reads the company's years and the permit (question 58, plan 1.4g)", () => {
    /** Everything but the two gates: physical and paperwork recorded, the balance paid. Closing is then decided by the gates alone. */
    async function paidJobWithPaperwork() {
      const e = await physicalJob();
      await schedule(e);
      await payTo(e, [["deposit", "3000.00"], ["progress", "3000.00"], ["final", "4000.00"]]);
      await bothDocs(e);
      await record(e.projectId, "paperwork");
      expect(await paidNow(e)).toBe(true);
      return e;
    }

    it("33: a warranty is not stored while its labor years are not a number; a stored number is", async () => {
      const e = await physicalJob();
      const json = (laborYears: unknown) => JSON.stringify({ laborYears, number: null, schema: WARR });
      expect(await tryDoc(e, { kind: "warranty", json: json(null) })).toMatch(/^RT409: labor_years_not_set: Warranty: labor years not set/);
      expect(await tryDoc(e, { kind: "warranty", json: `{"number":null,"schema":"${WARR}"}` })).toMatch(/^RT409: labor_years_not_set: /);
      expect(await tryDoc(e, { kind: "warranty", json: json("7") })).toMatch(/^RT409: labor_years_not_set: /);
      expect(await tryDoc(e, { kind: "warranty", json: json(7) })).toBe("no error");
      // The certificate carries no years and is not affected.
      expect(await tryDoc(e, { kind: "completion_certificate" })).toBe("no error");
    });

    it("34: closing lists 'Warranty: labor years not set' while the company value is unset, even with the rest ready; typing it opens closing", async () => {
      const e = await paidJobWithPaperwork();
      await permitRow(e.projectId, { required: "no" });
      await setYears(null);
      try {
        expect(await tryCompletion(e.projectId, "closed")).toMatch(/^RT409: labor_years_not_set: Warranty: labor years not set/);
        expect(await recordCount(e.projectId)).toEqual(["paperwork", "physical"]);
      } finally {
        await setYears(7);
      }
      expect(await tryCompletion(e.projectId, "closed")).toBe("no error");
    });

    it("35: closing lists 'Permit: final inspection not passed' until the permit is Completed or 'No permit needed' is recorded", async () => {
      const refused = /^RT409: permit_final_not_passed: Permit: final inspection not passed/;
      // no permit record at all
      const none = await paidJobWithPaperwork();
      expect(await tryCompletion(none.projectId, "closed")).toMatch(refused);
      // every status before Completed, and Unknown
      const e = await paidJobWithPaperwork();
      expect(await tryCompletion(e.projectId, "closed")).toMatch(refused);
      let head = await permitRow(e.projectId, { required: "unknown" });
      expect(await tryCompletion(e.projectId, "closed")).toMatch(refused);
      for (const status of ["drafted", "applied", "pulled", "posted", "inspection_scheduled"]) {
        head = await permitRow(e.projectId, { required: "yes", status, supersedes: head });
        expect(await tryCompletion(e.projectId, "closed"), status).toMatch(refused);
      }
      head = await permitRow(e.projectId, { required: "yes", status: "completed", supersedes: head });
      expect(await tryCompletion(e.projectId, "closed")).toBe("no error");
      // "No permit needed" (its reason is held by the table) is the other way past
      const no = await paidJobWithPaperwork();
      await permitRow(no.projectId, { required: "no" });
      expect(await tryCompletion(no.projectId, "closed")).toBe("no error");
      // the gate reads the current record: a later, earlier-status record closes the way again
      head = await permitRow(e.projectId, { required: "yes", status: "pulled", supersedes: head });
      expect(await tryCompletion(e.projectId, "closed")).toMatch(refused);
    });

    it("36: the certificate and the paperwork steps are not blocked by the permit, with no permit record at all", async () => {
      const e = await physicalJob();
      expect((await w.pool.query("select 1 from permit where project_id = $1", [e.projectId])).rowCount).toBe(0);
      await doc(e, { kind: "completion_certificate" });
      await doc(e, { kind: "warranty" });
      expect(await tryCompletion(e.projectId, "paperwork")).toBe("no error");
      // Physical completion needs no permit either (a fresh job with its stage photos and no punch items).
      const f = await executedAt(w, "10000.00");
      await allStages(f.projectId);
      expect(await tryCompletion(f.projectId, "physical")).toBe("no error");
    });

    it("37: the 5 and 10 years of question 58 are a suggestion alone: a company with neither typed has no value, and no row reads one", async () => {
      await setYears(null);
      const e = await executedAt(w, "10000.00");
      expect(await yearsNow()).toBeNull();
      expect(await warranty(e.projectId)).toBeTruthy();
      expect((await w.pool.query("select labor_years from warranty_record where project_id = $1", [e.projectId])).rows).toEqual([{ labor_years: null }]);
      expect(await tryWarranty(e.projectId, { years: 5, supersedes: null })).toMatch(/^42501: /);
      expect(await tryWarranty(e.projectId, { years: 10, supersedes: null })).toMatch(/^42501: /);
    });
  });

  describe("a change order moves the documents", () => {
    it("20: after a change order the documents must name the new contract version; the old ones stay intact; paperwork needs the new ones", async () => {
      const e = await physicalJob();
      const oldCert = await doc(e, { kind: "completion_certificate" });
      const oldWarranty = await doc(e, { kind: "warranty" });
      const frozen = () => md5Rows(w.pool as unknown as pg.PoolClient, "select * from closeout_document where id = any($1)", [[oldCert, oldWarranty]]);
      const before = await frozen();
      const newVersion = await owner(async (c) => {
        const v = await rawChangeVersion(c, { rootVersionId: e.versionId, totalCents: e.totalCents + 100000n });
        await rawApproveChange(c, v.versionId);
        await acceptChange(c, v.versionId);
        return v.versionId;
      });
      expect(await contractVersion(e.agreementId)).toBe(newVersion);
      // The paperwork flag is checked against the new contract version: the old documents no longer satisfy it.
      expect(await tryCompletion(e.projectId, "paperwork")).toMatch(/^RT409: certificate_missing: /);
      expect(await tryDoc(e, { supersedes: oldCert })).toMatch(/^RT409: contract_version_moved: /);
      await doc(e, { version: newVersion, supersedes: oldCert });
      expect(await tryCompletion(e.projectId, "paperwork")).toMatch(/^RT409: warranty_missing: /);
      expect(await tryDoc(e, { kind: "warranty", version: newVersion, supersedes: oldWarranty })).toBe("no error");
      await doc(e, { kind: "warranty", version: newVersion, supersedes: oldWarranty });
      expect(await tryCompletion(e.projectId, "paperwork")).toBe("no error");
      const kept = (await w.pool.query("select id, contract_version_id from closeout_document where id = any($1)", [[oldCert, oldWarranty]])).rows;
      expect(kept.map((r) => r.contract_version_id)).toEqual([e.versionId, e.versionId]);
      expect(await frozen()).toBe(before);
    });

    it("21: a callback names the original's contract version as it stands", async () => {
      const e = await physicalJob();
      const prop = await propertyOf(e.projectId);
      const newVersion = await owner(async (c) => {
        const v = await rawChangeVersion(c, { rootVersionId: e.versionId, totalCents: e.totalCents + 100000n });
        await rawApproveChange(c, v.versionId);
        await acceptChange(c, v.versionId);
        return v.versionId;
      });
      expect(await tryCallback(prop, e.projectId, e.versionId)).toMatch(/^RT409: contract_version_moved: /);
      expect(await tryCallback(prop, e.projectId, newVersion)).toBe("no error");
    });
  });

  describe("warranty record", () => {
    it("22: labor_years equals the company setting at insert (null when unset), copied as it stands", async () => {
      const e = await executedAt(w, "10000.00");
      await setYears(null);
      expect(await tryWarranty(e.projectId, { years: 5 })).toMatch(/^42501: /);
      expect(await tryWarranty(e.projectId, { years: null })).toBe("no error");
      await w.pool.query("update company set labor_warranty_years = 7 where id = $1", [w.companyA]);
      try {
        expect(await tryWarranty(e.projectId, { years: null })).toMatch(/^42501: /);
        expect(await tryWarranty(e.projectId, { years: 5 })).toMatch(/^42501: /);
        expect(await tryWarranty(e.projectId, { years: 7 })).toBe("no error");
        const id = await warranty(e.projectId, { years: 7 });
        expect((await w.pool.query("select labor_years from warranty_record where id = $1", [id])).rows[0].labor_years).toBe(7);
      } finally {
        await w.pool.query("update company set labor_warranty_years = null where id = $1", [w.companyA]);
      }
    });

    it("23: the shape: no stored area (QTY-4), documents of the same project, the chain head, Owner/Admin only", async () => {
      const e = await executedAt(w, "10000.00");
      const other = await executedAt(w, "10000.00");
      const cols = (await w.pool.query("select column_name from information_schema.columns where table_name = 'warranty_record' and column_name like '%square%'")).rows;
      expect(cols).toEqual([]);
      const mine = await jobDoc(e.projectId, "shift_code_photo");
      const theirs = await jobDoc(other.projectId, "receipt");
      expect(await tryWarranty(e.projectId, { shift: mine })).toBe("no error");
      for (const o of [{ shift: theirs }, { receipt: theirs }, { registration: theirs }]) expect(await tryWarranty(e.projectId, o)).toMatch(/^23514: /);
      const first = await warranty(e.projectId, { shift: mine });
      expect(await tryWarranty(e.projectId)).toMatch(/^RT409: warranty_moved: /);
      expect(await tryWarranty(e.projectId, { supersedes: randomUUID() })).toMatch(/^RT409: warranty_moved: /);
      const second = await warranty(e.projectId, { supersedes: first });
      expect(await tryWarranty(e.projectId, { supersedes: first })).toMatch(/^RT409: warranty_moved: /);
      expect(await tryWarranty(e.projectId, { supersedes: second })).toBe("no error");
      for (const m of [w.crewA, w.estimatorA]) expect(await tryWarranty(other.projectId, {}, m)).toMatch(/^42501: /);
    });
  });

  describe("callbacks", () => {
    it("24: a callback needs the original's physical completion (RT409 callback_needs_completion)", async () => {
      const e = await executedAt(w, "10000.00");
      const prop = await propertyOf(e.projectId);
      expect(await tryCallback(prop, e.projectId, e.versionId)).toMatch(/^RT409: callback_needs_completion: /);
      await allStages(e.projectId);
      await record(e.projectId, "physical");
      expect(await tryCallback(prop, e.projectId, e.versionId)).toBe("no error");
    });

    it("25: the same property, the original's contract version, Owner/Admin only", async () => {
      const e = await physicalJob();
      const other = await executedAt(w, "10000.00");
      const prop = await propertyOf(e.projectId);
      const elsewhere = await propertyOf(other.projectId);
      expect(await tryCallback(elsewhere, e.projectId, e.versionId)).toMatch(/^23514: /);
      expect(await tryCallback(prop, e.projectId, other.versionId)).toMatch(/^RT409: contract_version_moved: /);
      expect(await tryCallback(prop, e.projectId, null)).toMatch(/^RT409: contract_version_moved: /);
      expect(await tryCallback(prop, randomUUID(), e.versionId)).toMatch(/^23514: /);
      for (const m of [w.crewA, w.estimatorA]) expect(await tryCallback(prop, e.projectId, e.versionId, m)).toMatch(/^42501: /);
    });

    it("26: the callback columns never change; other columns still do", async () => {
      const e = await physicalJob();
      const other = await executedAt(w, "10000.00");
      const cb = await callback(e);
      expect(await tryOwner("update project set callback_of_project_id = null, callback_of_version_id = null where id = $1", [cb])).toMatch(/^42501: /);
      expect(await tryOwner("update project set callback_of_project_id = $2 where id = $1", [cb, other.projectId])).toMatch(/^42501: /);
      expect(await tryOwner("update project set callback_of_version_id = $2 where id = $1", [cb, other.versionId])).toMatch(/^42501: /);
      expect(await tryOwner("update project set callback_of_project_id = $2, callback_of_version_id = $3 where id = $1", [other.projectId, e.projectId, e.versionId])).toMatch(/^42501: /);
      expect(await tryOwner("update project set next_action = 'Synthetic: second visit' where id = $1", [cb])).toBe("no error");
    });

    it("27: DUP-1 lets a callback open beside its open original of the same work type; a plain duplicate is still refused", async () => {
      const e = await physicalJob();
      const prop = await propertyOf(e.projectId);
      const open = (await w.pool.query("select status, work_type from project where id = $1", [e.projectId])).rows[0];
      expect(open).toEqual({ status: "open", work_type: "replacement" });
      await callback(e);
      await callback(e);
      expect(await tryOwner(PROJECT, projectParams(prop, null, null))).toMatch(/^23505: /);
      const def = (await w.pool.query<{ indexdef: string }>("select indexdef from pg_indexes where indexname = 'project_one_open_per_work_type'")).rows[0]!.indexdef;
      expect(def).toMatch(/callback_of_project_id IS NULL/);
    });

    it("28: any estimate_version insert on a callback project is RT409 callback_no_charge; the original still prices", async () => {
      const e = await physicalJob();
      const cb = await callback(e);
      const INSERT = `insert into estimate_version (company_id, project_id, property_id, option_id, number, idempotency_key, request_sha256, pricing_mode, extras_cents, constants_version,
                        recipe_id, recipe_version, priced_at, snapshot_json, snapshot_sha256, customer_json, view_estimate, view_internal, warnings, prepared_by, created_xact)
                      select r.company_id, $2::uuid, r.property_id, r.option_id, 99, $3, $4, r.pricing_mode, 0, r.constants_version, r.recipe_id, r.recipe_version, r.priced_at,
                             r.snapshot_json, r.snapshot_sha256, r.customer_json, r.view_estimate, r.view_internal, r.warnings, r.prepared_by, 0
                        from estimate_version r where r.id = $1`;
      expect(await tryOwner(INSERT, [e.versionId, cb, k(), hash])).toMatch(/^RT409: callback_no_charge: a callback is work on the original contract; it has no quote/);
      expect(await tryOwner(INSERT, [e.versionId, e.projectId, k(), hash])).not.toMatch(/callback_no_charge/);
    });

    it("29: a cost on the callback may post to the original job; to an unrelated project it is refused; the original may not post to the callback", async () => {
      const e = await physicalJob();
      const other = await executedAt(w, "10000.00");
      const cb = await callback(e);
      const COST = `insert into cost_entry (company_id, project_id, posts_to_project_id, line_key, state, amount_cents, idempotency_key, request_sha256)
                    values ($1, $2, $3, 'synthetic-warranty-visit', 'estimated', 12500, $4, $5)`;
      const cost = (project: string, postsTo: string) => tryOwner(COST, [w.companyA, project, postsTo, k(), hash]);
      expect(await cost(cb, e.projectId)).toBe("no error");
      expect(await cost(cb, cb)).toBe("no error");
      expect(await cost(cb, other.projectId)).toMatch(/^23514: posts_to_not_allowed/);
      expect(await cost(e.projectId, cb)).toMatch(/^23514: posts_to_not_allowed/);
      expect(await cost(other.projectId, e.projectId)).toMatch(/^23514: posts_to_not_allowed/);
    });
  });

  describe("every new table", () => {
    it("30: updates and deletes are refused (42501), the append-only and no-truncate triggers exist, and the audit row is written", async () => {
      const e = await physicalJob();
      const first = await punch({ project: e.projectId });
      for (const t of NEW_TABLES) {
        expect(await tryOwner(`update ${t} set created_by = created_by`, []), t).toMatch(/^42501: /);
        expect(await tryOwner(`delete from ${t}`, []), t).toMatch(/^42501: /);
        const { rows } = await w.pool.query<{ tgname: string }>("select tgname from pg_trigger where tgrelid = $1::regclass and not tgisinternal order by tgname", [t]);
        const names = rows.map((r) => r.tgname);
        for (const n of [`${t}_append_only`, `${t}_no_truncate`, `${t}_guard`, `${t}_audit`, "refuse_link_writes"]) expect(names, t).toContain(n);
        const pol = await w.pool.query("select count(*)::int as n from pg_policies where tablename = $1", [t]);
        expect(pol.rows[0].n, t).toBe(1);
        const rls = (await w.pool.query("select relrowsecurity, relforcerowsecurity from pg_class where relname = $1", [t])).rows[0];
        expect(rls, t).toEqual({ relrowsecurity: true, relforcerowsecurity: true });
      }
      expect((await w.pool.query("select action from audit_event where table_name = 'punch_item' and record_id = $1", [first])).rows).toEqual([{ action: "insert" }]);
      const docId = await doc(e);
      const audit = (await w.pool.query("select to_jsonb(a)::text as t from audit_event a where table_name = 'closeout_document' and record_id = $1", [docId])).rows[0].t as string;
      expect(audit).not.toContain('"canonical_json":');
      expect(audit).not.toContain('"pdf":');
      expect(audit).toContain('"canonical_sha256":');
    });

    it("31: company B sees none of A's rows and cannot write into A", async () => {
      for (const t of NEW_TABLES) {
        const a = await w.pool.query(`select count(*)::int as n from ${t}`);
        expect(a.rows[0].n, t).toBeGreaterThan(0);
        const b = await withTenant(w.requests, { companyId: w.companyB, userId: w.ownerB.userId }, (c) => c.query(`select count(*)::int as n from ${t}`));
        expect(b.rows[0].n, t).toBe(0);
      }
      const e = await executedAt(w, "10000.00");
      const asB = await withTenant(w.requests, { companyId: w.companyB, userId: w.ownerB.userId }, (c) => attemptWithMessage(c, PUNCH, punchParams({ project: e.projectId })));
      expect(asB).toMatch(/^42501: /);
    });

    it("32: the new functions pin their search_path, run as the caller, and are not executable by public", async () => {
      const names = ["agreement_paid", "cost_posts_to_allowed", "punch_item_guard", "closeout_check_guard", "completion_record_guard", "closeout_document_guard",
        "warranty_record_guard", "estimate_version_callback_guard", "project_callback_guard"];
      const { rows } = await w.pool.query<{ proname: string; prosecdef: boolean; proconfig: string[] | null; public_exec: boolean }>(
        "select proname, prosecdef, proconfig, has_function_privilege('public', oid, 'execute') as public_exec from pg_proc where proname = any($1) and pronamespace = 'public'::regnamespace",
        [names],
      );
      expect(rows.map((r) => r.proname).sort()).toEqual([...names].sort());
      for (const r of rows) {
        expect(r.prosecdef, r.proname).toBe(false);
        expect(r.proconfig, r.proname).toContain("search_path=public, pg_temp");
        expect(r.public_exec, r.proname).toBe(false);
      }
    });
  });

  describe("concurrency: the closeout lock", () => {
    it("33: a punch item written in an open transaction holds back physical completion, which then sees it (RT409 punch_open)", async () => {
      const e = await executedAt(w, "10000.00");
      await allStages(e.projectId);
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      let inserted!: () => void;
      const insertedP = new Promise<void>((resolve) => (inserted = resolve));
      const tx1 = withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, async (c) => {
        await c.query(PUNCH, punchParams({ project: e.projectId }));
        inserted();
        await gate;
      });
      await insertedP;
      let settledEarly = false;
      const [sql, p] = completion(e.projectId, "physical");
      const tx2 = withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, (c) => attemptWithMessage(c, sql, p)).finally(() => (settledEarly = true));
      await new Promise((r) => setTimeout(r, 400));
      expect(settledEarly).toBe(false);
      release();
      await tx1;
      expect(await tx2).toMatch(/^RT409: punch_open: /);
      expect(await recordCount(e.projectId)).toEqual([]);
    }, 60_000);
  });
  describe("A12a round 1 (2026-11-29): the entered completion day, closing on the current documents, a callback's own closing rule", () => {
    const PHYS = `insert into completion_record (company_id, project_id, kind, completed_on, supersedes_id, idempotency_key, request_sha256)
                  values ($1, $2, 'physical', $3::date, $4, $5, $6) returning id`;
    const dayPlus = async (n: number) =>
      (await w.pool.query<{ d: string }>("select to_char((now() at time zone time_zone)::date + $2::int, 'YYYY-MM-DD') d from company where id = $1", [w.companyA, n])).rows[0]!.d;
    const physOn = async (projectId: string, on: string | null, supersedes: string | null = null) => tryOwner(PHYS, [w.companyA, projectId, on, supersedes, k(), hash]);
    const physId = async (projectId: string, on: string, supersedes: string | null = null) =>
      owner(async (c) => (await c.query<{ id: string }>(PHYS, [w.companyA, projectId, on, supersedes, k(), hash])).rows[0]!.id);

    it("35a: physical completion needs its entered day: not null, not in the future, not before the first work day; only a physical record carries one", async () => {
      const e = await executedAt(w, "10000.00");
      await allStages(e.projectId);
      expect(await physOn(e.projectId, null)).toMatch(/^23514: completed_on_required/);
      expect(await physOn(e.projectId, await dayPlus(1))).toMatch(/^RT409: completed_on_future: /);
      await backdateExecution(w, e.agreementId, 20);
      const first = await dayPlus(-5);
      await owner((c) => c.query("insert into work_day (company_id, agreement_id, work_day, idempotency_key, request_sha256) values (app_company_id(), $1, $2::date, $3, $4)", [e.agreementId, first, k(), hash]));
      expect(await physOn(e.projectId, await dayPlus(-6))).toMatch(/^RT409: completed_on_before_work: /);
      expect(await physOn(e.projectId, first)).toBe("no error");
      expect(await tryOwner("insert into completion_record (company_id, project_id, kind, completed_on, idempotency_key, request_sha256) values ($1, $2, 'paperwork', $3::date, $4, $5)", [w.companyA, e.projectId, first, k(), hash])).toMatch(/^23514: /);
    });

    // Gates 3 (migration 369): the same refusals pass once the press is on record for the job and the key (the route records it first, in the same transaction).
    const ack = (c: pg.PoolClient, projectId: string, key: string) =>
      c.query(
        `insert into warning_ack (company_id, project_id, warning_key, subject_table, subject_id, fingerprint, warning_text, warning_values, acknowledged_by)
         values (app_company_id(), $1::uuid, $2::text, 'project', $1::uuid::text, encode(sha256(convert_to($1::uuid::text || $2::text, 'UTF8')), 'hex'), 'Synthetic warning', '{}'::jsonb, $3)`,
        [projectId, key, w.ownerA.userId],
      );
    it("35h: an acknowledged stage photo or punch item passes the database too; each key lets through only its own rule", async () => {
      const e = await executedAt(w, "10000.00");
      // no photos at all and an open punch item: each needs its own press (the completion day rules are not acknowledged: they still refuse)
      await punch({ project: e.projectId });
      const attemptOn = (day: string, keys: string[]) =>
        owner(async (c) => {
          await c.query("savepoint s");
          try {
            for (const key of keys) await ack(c, e.projectId, key);
            await c.query(PHYS, [w.companyA, e.projectId, day, null, k(), hash]);
            await c.query("rollback to savepoint s");
            return "no error";
          } catch (error) {
            await c.query("rollback to savepoint s");
            return `${(error as { code?: string }).code}: ${(error as Error).message.slice(0, 40)}`;
          }
        });
      const attempt = async (keys: string[]) => attemptOn(await dayPlus(0), keys);
      expect(await attempt([])).toMatch(/^RT409: missing_stage_photo/);
      expect(await attempt(["closeout.missing_stage_photo"])).toMatch(/^RT409: punch_open/);
      expect(await attempt(["closeout.missing_stage_photo", "closeout.punch_open"])).toBe("no error");
      // a future day is a refusal whatever is on record
      expect(await attemptOn(await dayPlus(1), ["closeout.completed_on_future", "closeout.missing_stage_photo", "closeout.punch_open"])).toMatch(/^RT409: completed_on_future/);
    });

    it("35b: a correction names the head, only moves the day earlier, needs no new photos, and the first row stays", async () => {
      const e = await physicalJob();
      await backdateExecution(w, e.agreementId, 20);
      const head = (await w.pool.query<{ id: string }>("select id from completion_record where project_id = $1 and kind = 'physical'", [e.projectId])).rows[0]!.id;
      const today0 = await dayPlus(0);
      expect(await physOn(e.projectId, await dayPlus(-1))).toMatch(/^23505: /); // a second first record
      expect(await physOn(e.projectId, today0, head)).toMatch(/^RT409: completed_on_not_earlier: /);
      expect(await physOn(e.projectId, await dayPlus(1), head)).toMatch(/^RT409: completed_on_future: /);
      expect(await physOn(e.projectId, await dayPlus(-2), randomUUID())).toMatch(/^23514: /);
      await punch({ project: e.projectId });
      const fix = await physId(e.projectId, await dayPlus(-2), head);
      expect(await physOn(e.projectId, await dayPlus(-3), head)).toMatch(/^RT409: completion_moved: /);
      expect(await physOn(e.projectId, await dayPlus(-3), fix)).toBe("no error");
      expect(Number((await w.pool.query("select count(*) n from completion_record where project_id = $1 and kind = 'physical'", [e.projectId])).rows[0].n)).toBe(2); // the attempts above roll back
      expect(await tryOwner("update completion_record set completed_on = completed_on - 1 where id = $1", [head])).not.toBe("no error");
    });

    it("35c: closing reads the certificate and warranty of the current contract version, not only the paperwork record", async () => {
      const e = await physicalJob();
      await schedule(e);
      await payTo(e, [["deposit", "3000.00"], ["progress", "3000.00"], ["final", "4000.00"]]);
      await bothDocs(e);
      await record(e.projectId, "paperwork");
      await closeGates(e.projectId);
      const newVersion = await owner(async (c) => {
        const v = await rawChangeVersion(c, { rootVersionId: e.versionId, totalCents: e.totalCents + 100000n });
        await rawApproveChange(c, v.versionId);
        await acceptChange(c, v.versionId);
        await writeChangeSchedule(c, e.agreementId, v.versionId);
        return v.versionId;
      });
      expect(await tryCompletion(e.projectId, "closed")).toMatch(/^RT409: certificate_missing: /);
      const cert = (await w.pool.query<{ id: string }>("select id from closeout_document where project_id = $1 and kind = 'completion_certificate'", [e.projectId])).rows[0]!.id;
      await doc(e, { version: newVersion, supersedes: cert });
      expect(await tryCompletion(e.projectId, "closed")).toMatch(/^RT409: warranty_missing: /);
    });

    it("35e: round 2: the completion day is not before the job began (the execution day; a callback's own creation day), and the first work day counts only contractor days", async () => {
      const e = await executedAt(w, "10000.00");
      await allStages(e.projectId);
      expect(await physOn(e.projectId, await dayPlus(-1))).toMatch(/^RT409: completed_on_before_start: /);
      expect(await physOn(e.projectId, await dayPlus(0))).toBe("no error");
      const f = await physicalJob();
      const cb = await callback(f);
      await allStages(cb);
      expect(await physOn(cb, await dayPlus(-1))).toMatch(/^RT409: completed_on_before_start: /);
      expect(await physOn(cb, await dayPlus(0))).toBe("no error");
      // a correction is bounded the same way: below the job's start is refused, an earlier day above it is taken
      await backdateExecution(w, f.agreementId, 5);
      const head = (await w.pool.query<{ id: string }>("select id from completion_record where project_id = $1 and kind = 'physical'", [f.projectId])).rows[0]!.id;
      expect(await physOn(f.projectId, await dayPlus(-6), head)).toMatch(/^RT409: completed_on_before_start: /);
      expect(await physOn(f.projectId, await dayPlus(-5), head)).toBe("no error");
    });

    it("35f: round 2: a correction of the completion day makes the rendered certificate stale; paperwork needs a new one that prints the corrected day", async () => {
      const e = await physicalJob();
      await backdateExecution(w, e.agreementId, 20);
      await bothDocs(e);
      const head = (await w.pool.query<{ id: string }>("select id from completion_record where project_id = $1 and kind = 'physical'", [e.projectId])).rows[0]!.id;
      await physId(e.projectId, await dayPlus(-2), head);
      expect(await tryCompletion(e.projectId, "paperwork")).toMatch(/^RT409: certificate_missing: /);
      const cert = (await w.pool.query<{ id: string }>("select id from closeout_document where project_id = $1 and kind = 'completion_certificate'", [e.projectId])).rows[0]!.id;
      await doc(e, { supersedes: cert });
      expect(await tryCompletion(e.projectId, "paperwork")).toBe("no error");
    });

    it("35g: round 2: a change cannot be accepted on a closed job (RT409 job_closed); before it closes it is accepted as before", async () => {
      const e = await physicalJob();
      await schedule(e);
      await payTo(e, [["deposit", "3000.00"], ["progress", "3000.00"], ["final", "4000.00"]]);
      await bothDocs(e);
      await record(e.projectId, "paperwork");
      await closeGates(e.projectId);
      const pending = await owner(async (c) => {
        const v = await rawChangeVersion(c, { rootVersionId: e.versionId, totalCents: e.totalCents + 100000n });
        await rawApproveChange(c, v.versionId);
        return v.versionId;
      });
      await record(e.projectId, "closed");
      const failed = await owner(async (c) => acceptChange(c, pending).then(() => "accepted", (error: Error) => error.message));
      expect(failed).toMatch(/job_closed/);
    });

    it("35d: a callback closes without the paid rule, the paperwork record, the certificate, the warranty and the company's years, but needs its own physical completion and any permit it has passed", async () => {
      const e = await physicalJob();
      const cb = await callback(e);
      await setYears(null);
      expect(await tryCompletion(cb, "closed")).toMatch(/^RT409: physical_missing: /);
      await allStages(cb);
      await record(cb, "physical");
      // a permit it has must have passed
      const open = await permitRow(cb, { required: "yes", status: "pulled" });
      expect(await tryCompletion(cb, "closed")).toMatch(/^RT409: permit_final_not_passed: /);
      await permitRow(cb, { required: "yes", status: "completed", supersedes: open });
      expect(await tryCompletion(cb, "closed")).toBe("no error");
      // no permit record at all is fine for a callback
      const f = await physicalJob();
      const cb2 = await callback(f);
      await allStages(cb2);
      await record(cb2, "physical");
      expect(await tryCompletion(cb2, "closed")).toBe("no error");
      expect(await recordCount(cb2)).toEqual(["physical"]);
    });
  });
});
