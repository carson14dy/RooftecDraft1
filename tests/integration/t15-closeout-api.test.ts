import { createHash, randomUUID } from "node:crypto";

import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { writeChangeSchedule } from "../../server/payment-ledger";
import { backdateExecution, sha256 } from "./agreement-helpers";
import { hasDatabase, newProject, type Member, type World } from "./helpers";
import { executedAt, pay, paymentApiWorld, postSchedule, settled, today, type ExecutedAt } from "./payment-api-helpers";
import { asMember } from "./payment-sql-helpers";
import { key } from "./quote-helpers";
import { acceptChange, rawApproveChange, rawChangeVersion } from "./t15-sql-helpers";

// T15 (C.5, C.6, N18-12): the closeout routes over HTTP. Physical completion, paperwork completion and the paid balance
// are three independent facts; paid is never stored, it comes from the ledger. Synthetic values only.

const STAGES = ["before_work", "decking_repairs", "underlayment_flashing", "finished_cleanup"] as const;
const PDF = Buffer.from("%PDF-1.4\n% synthetic closeout document\n", "latin1");
const PDF_SHA = createHash("sha256").update(PDF).digest("hex");
const hash = sha256("synthetic-request");

describe.skipIf(!hasDatabase)("T15: closeout routes", () => {
  let w: World;
  const at = (id: string, tail = "") => (tail.startsWith("/") ? `/api/projects/${id}${tail}` : `/api/projects/${id}/closeout${tail}`);
  const read = (id: string, m: Member | null = w.ownerA) => w.request(m, "GET", at(id));
  const count = async (sql: string, params: unknown[] = []) => Number((await w.pool.query<{ n: string }>(sql, params)).rows[0]!.n);

  async function addPhoto(projectId: string, stage: string): Promise<string> {
    const id = randomUUID();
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

  const DOC = `insert into closeout_document (company_id, project_id, agreement_id, kind, schema, contract_version_id, canonical_json, canonical_sha256, pdf, byte_size, sha256,
                                             number, number_unknown_reason, supersedes_id, idempotency_key, request_sha256)
               values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, null, 'numbering format not set', null, $12, $13) returning id`;
  async function bothDocs(e: ExecutedAt) {
    for (const kind of ["completion_certificate", "warranty"] as const) {
      const schema = kind === "warranty" ? "rooftec.warranty/1" : "rooftec.completion-certificate/1";
      const day = (await w.pool.query<{ d: string }>(`select to_char(r.completed_on, 'YYYY-MM-DD') d from completion_record r where r.project_id = $1 and r.kind = 'physical' and not exists (select 1 from completion_record n where n.supersedes_id = r.id)`, [e.projectId])).rows[0]?.d ?? null;
      const json = JSON.stringify(kind === "warranty" ? { laborYears: 7, number: null, schema } : { number: null, physicalCompletionOn: day, schema });
      await asMember(w, w.ownerA, (c: pg.PoolClient) =>
        c.query(DOC, [w.companyA, e.projectId, e.agreementId, kind, schema, e.versionId, json, sha256(json), PDF, PDF.length, PDF_SHA, `doc-${randomUUID()}`, hash]),
      );
    }
  }
  /** The company's own years, typed by the Owner (a test input; no number is the company's default). */
  const setYears = async (years: number | null) => {
    const co = await w.request(w.ownerA, "GET", "/api/company");
    const r = await w.request(w.ownerA, "PATCH", "/api/company", { name: co.body.name, revision: co.body.revision, laborWarrantyYears: years });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
  };
  const noPermit = async (projectId: string) => {
    const r = await w.request(w.ownerA, "POST", `/api/projects/${projectId}/permits`, { idempotencyKey: key("permit"), expectedCurrentPermitId: null, permitRequired: "no", noPermitReason: "Synthetic: no permit on this job" });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
  };
  const schedule = async (e: ExecutedAt) => {
    const r = await postSchedule(w, e.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
  };
  async function payAll(e: ExecutedAt) {
    const day = await today(w);
    for (const [installment, amount] of [["deposit", "3000.00"], ["progress", "4000.00"], ["final", "3000.00"]] as const) {
      const r = await pay(w, e.agreementId, settled(amount, installment, day));
      expect(r.status, JSON.stringify(r.body)).toBe(201);
    }
  }
  const complete = async (id: string, kind: string, m: Member = w.ownerA, k = key("done")) =>
    w.request(m, "POST", at(id, "/completion"), { idempotencyKey: k, kind, ...(kind === "physical" ? { completedOn: await today(w) } : {}) });
  /** The fingerprints of every pending warning in a 409 acknowledge_required answer, and the keys it names. */
  const prints = (r: { status: number; body: { error?: string; warnings?: { fingerprint: string }[] } }) => (r.body.warnings ?? []).map((x) => x.fingerprint);
  const keys = (r: { body: { warnings?: { key: string }[] } }) => (r.body.warnings ?? []).map((x) => x.key);
  const punch = (id: string, body: Record<string, unknown>, m: Member = w.ownerA) =>
    w.request(m, "POST", `/api/projects/${id}/punch-items`, { idempotencyKey: key("punch"), ...body });

  beforeAll(async () => {
    w = await paymentApiWorld("t15closeapi");
  }, 180_000);
  afterAll(async () => w?.close());

  it("a. C.5: complete-but-unpaid is representable; closed is refused with not_paid", async () => {
    const e = await executedAt(w, "10000.00");
    await schedule(e);
    const before = await read(e.projectId);
    expect(before.status, JSON.stringify(before.body)).toBe(200);
    expect(before.body.flags).toEqual({ physical: false, paperwork: false, paid: { known: true, value: false } });
    expect(before.body.note).toBe("Paid status is tracked separately.");
    await allStages(e.projectId);
    const physical = await complete(e.projectId, "physical");
    expect(physical.status, JSON.stringify(physical.body)).toBe(201);
    // Physical alone moves physical alone: paperwork and paid stay as they were (the three flags are apart).
    expect((await read(e.projectId)).body.flags).toEqual({ physical: true, paperwork: false, paid: { known: true, value: false } });
    await bothDocs(e);
    const paperwork = await complete(e.projectId, "paperwork");
    expect(paperwork.status, JSON.stringify(paperwork.body)).toBe(201);
    const view = await read(e.projectId);
    expect(view.body.flags).toEqual({ physical: true, paperwork: true, paid: { known: true, value: false } });
    expect(view.body.money).toEqual({ contract: "10000.00", collected: "0.00", outstanding: "10000.00" });
    expect(view.body.documents.map((d: { kind: string }) => d.kind).sort()).toEqual(["completion_certificate", "warranty"]);
    expect(view.body.documents[0].contractVersionId).toBe(e.versionId);
    const closed = await complete(e.projectId, "closed");
    expect(closed.status).toBe(409);
    expect(closed.body.error).toBe("not_paid");
    expect(view.body.closeAllowed.ok).toBe(false);
    // Closing lists every reason, in the guard's order: the money, the company's years, the permit (A12a).
    expect(view.body.closeAllowed.reasons.map((r: { code: string }) => r.code)).toEqual(["not_paid", "labor_years_not_set", "permit_final_not_passed"]);
    expect(view.body.closeAllowed.reasons.map((r: { message: string }) => r.message).slice(1)).toEqual(["Warranty: labor years not set", "Permit: final inspection not passed"]);
    expect(view.body.laborWarranty).toEqual({ years: null, display: "Not set" });
    expect(await count("select count(*) as n from completion_record where project_id = $1 and kind = 'closed'", [e.projectId])).toBe(0);
  });

  it("b. C.6: every record names who and when; no agreement means paid is unknown", async () => {
    const e = await executedAt(w, "10000.00");
    await allStages(e.projectId);
    const r = await complete(e.projectId, "physical");
    expect(r.status).toBe(201);
    expect(r.body.record.by).toBe(w.ownerA.userId);
    expect(typeof r.body.record.name).toBe("string");
    expect(Number.isNaN(Date.parse(r.body.record.at))).toBe(false);
    const view = await read(e.projectId);
    expect(view.body.records.physical).toMatchObject({ by: w.ownerA.userId, at: r.body.record.at });
    expect(view.body.records.paperwork).toBeNull();
    expect(view.body.records.closed).toBeNull();
    // a project with no executed agreement: paid is unknown, with its reason
    const bare = await newProject(w, w.ownerA, "9 Synthetic Bare Lane");
    const v = await read(bare.projectId);
    expect(v.status, JSON.stringify(v.body)).toBe(200);
    expect(v.body.flags.paid.known).toBe(false);
    expect(v.body.flags.paid.reason).toContain("no executed agreement");
    expect(v.body.money).toBeNull();
    // Closing with nothing recorded: physical completion would only warn, but the paperwork record still refuses (Carson, 2026-12-16)
    const closed = await complete(bare.projectId, "closed");
    expect(closed.status).toBe(409);
    expect(closed.body.error).toBe("paperwork_missing");
  });

  it("c. a missing stage, an open punch item, a moved punch item", async () => {
    const e = await executedAt(w, "10000.00");
    for (const s of ["before_work", "decking_repairs", "underlayment_flashing"]) await addPhoto(e.projectId, s);
    const missing = await complete(e.projectId, "physical");
    // A stage with no photo warns (Carson, 2026-12-16): nothing is written until the person acknowledges, then the record is made.
    expect(missing.status).toBe(409);
    expect(missing.body.error).toBe("acknowledge_required");
    expect(keys(missing)).toEqual(["closeout.missing_stage_photo"]);
    expect(missing.body.warnings[0].values).toEqual({ stages: ["finished_cleanup"], request: expect.any(String) });
    expect(await count("select count(*) as n from completion_record where project_id = $1", [e.projectId])).toBe(0);
    await addPhoto(e.projectId, "finished_cleanup");
    const open = await punch(e.projectId, { text: "Synthetic: re-seal the vent boot", status: "open" });
    expect(open.status, JSON.stringify(open.body)).toBe(201);
    const blocked = await complete(e.projectId, "physical");
    expect(blocked.status).toBe(409);
    expect(blocked.body.error).toBe("acknowledge_required");
    expect(keys(blocked)).toEqual(["closeout.punch_open"]);
    const mid = await read(e.projectId);
    expect(mid.body.punch).toEqual([{ id: open.body.item.id, text: "Synthetic: re-seal the vent boot", status: "open", photoId: null }]);
    expect(mid.body.stages.missing).toEqual([]);
    const done = await punch(e.projectId, { text: "Synthetic: re-seal the vent boot", status: "done", supersedesId: open.body.item.id });
    expect(done.status, JSON.stringify(done.body)).toBe(201);
    const stale = await punch(e.projectId, { text: "Synthetic: something else", status: "open", supersedesId: open.body.item.id });
    expect(stale.status).toBe(409);
    expect(stale.body.error).toBe("punch_moved");
    expect((await read(e.projectId)).body.punch.map((p: { status: string }) => p.status)).toEqual(["done"]);
    expect((await complete(e.projectId, "physical")).status).toBe(201);
  });

  it("d. closed after every installment is paid; replay is 200 with the same id; another key is already_recorded", async () => {
    const e = await executedAt(w, "10000.00");
    await schedule(e);
    await allStages(e.projectId);
    expect((await complete(e.projectId, "physical")).status).toBe(201);
    await bothDocs(e);
    expect((await complete(e.projectId, "paperwork")).status).toBe(201);
    await payAll(e);
    // Paid, with both documents: the two other gates still hold, each named in its own words, years first.
    const noYears = await complete(e.projectId, "closed");
    expect([noYears.status, noYears.body.error, noYears.body.message]).toEqual([409, "labor_years_not_set", "Warranty: labor years not set"]);
    await setYears(7);
    const noInspection = await complete(e.projectId, "closed");
    expect([noInspection.status, noInspection.body.error, noInspection.body.message]).toEqual([409, "permit_final_not_passed", "Permit: final inspection not passed"]);
    await noPermit(e.projectId);
    const k = key("closed");
    const closed = await complete(e.projectId, "closed", w.ownerA, k);
    expect(closed.status, JSON.stringify(closed.body)).toBe(201);
    // W52: closing carries the profit on the actual costs for the commission record. No cost is entered on this job, so it
    // reads unknown (never zero), and the line itself waits for A15b.
    expect(closed.body.commission).toMatchObject({ basis: "actual_costs", line: "waits_for_commission_record", profit: { known: false } });
    const view = await read(e.projectId);
    expect(view.body.flags.paid).toEqual({ known: true, value: true });
    expect(view.body.records.closed.by).toBe(w.ownerA.userId);
    expect(view.body.closeAllowed.ok).toBe(true);
    const again = await complete(e.projectId, "closed", w.ownerA, k);
    expect(again.status).toBe(200);
    expect(again.body.record.id).toBe(closed.body.record.id);
    const other = await complete(e.projectId, "closed");
    expect(other.status).toBe(409);
    expect(other.body.error).toBe("already_recorded");
    expect(other.body.message).toBe("This completion is already recorded.");
    expect(await count("select count(*) as n from completion_record where project_id = $1 and kind = 'closed'", [e.projectId])).toBe(1);
    // the order of the three facts is free: closed is refused on a job whose paperwork is missing, even when paid
    const f = await executedAt(w, "10000.00");
    await schedule(f);
    await payAll(f);
    const noPaperwork = await complete(f.projectId, "closed");
    expect(noPaperwork.status).toBe(409);
    expect(noPaperwork.body.error).toBe("paperwork_missing");
  });

  it("h. W52: closing carries the profit on the actual costs through A11's function; unknown stays unknown, a loss is not clamped, and no commission line or rate is made here", async () => {
    const e = await executedAt(w, "10000.00");
    const post = (path: string, body: unknown) => w.request(w.ownerA, "POST", path, body);
    await noPermit(e.projectId);
    // No cost entered yet: the profit is unknown (never zero) and says why.
    const before = await read(e.projectId);
    expect(before.body.commission).toMatchObject({ basis: "actual_costs", line: "waits_for_commission_record", profit: { known: false } });
    expect(before.body.commission.profit.reason).toBeTruthy();
    // The job's material order needs a cost entry that names it; a labor line is the other cost.
    const order = (await w.request(w.ownerA, "GET", `/api/projects/${e.projectId}/materials`)).body.orders[0];
    expect((await post(`/api/projects/${e.projectId}/cost-entries`, { idempotencyKey: key("ce"), lineKey: "shingles", state: "estimated", amount: "4000.00", materialOrderId: order.id })).status).toBe(201);
    const labor = await post(`/api/projects/${e.projectId}/cost-entries`, { idempotencyKey: key("ce"), lineKey: "labor", state: "estimated", amount: "2500.00" });
    expect(labor.status, JSON.stringify(labor.body)).toBe(201);
    // 10,000.00 - (4,000.00 + 2,500.00) = 3,500.00, in cents text
    expect((await read(e.projectId)).body.commission).toEqual({ basis: "actual_costs", line: "waits_for_commission_record", hasSeller: true, profit: { known: true, value: "350000" } });
    // an unknown cost makes it unknown again
    expect((await post(`/api/projects/${e.projectId}/cost-entries`, { idempotencyKey: key("ce"), lineKey: "dump", state: "estimated", unknownReason: "quote not in" })).status).toBe(201);
    expect((await read(e.projectId)).body.commission.profit).toMatchObject({ known: false });
    // A loss reads as a negative profit; the $0 floor for the rep belongs to the commission rule (COM-7, A15b), not to this read.
    const f = await executedAt(w, "10000.00");
    const forder = (await w.request(w.ownerA, "GET", `/api/projects/${f.projectId}/materials`)).body.orders[0];
    await noPermit(f.projectId);
    expect((await post(`/api/projects/${f.projectId}/cost-entries`, { idempotencyKey: key("ce"), lineKey: "shingles", state: "estimated", amount: "12000.00", materialOrderId: forder.id })).status).toBe(201);
    expect((await read(f.projectId)).body.commission.profit).toEqual({ known: true, value: "-200000" });
    // nothing here makes a commission line or reads a rate
    expect((await w.pool.query("select count(*)::int as n from cost_entry where lower(line_key) like '%commission%'")).rows[0].n).toBe(0);
  });

  it("e. a callback: needs completion, links the contract version, has no quote, posts cost to the original", async () => {
    const e = await executedAt(w, "10000.00");
    const body = { nextAction: "Synthetic: visit the leaking vent", nextActionDue: "2026-12-01" };
    const early = await w.request(w.ownerA, "POST", at(e.projectId, "/callbacks"), { idempotencyKey: key("cb"), ...body });
    expect(early.status).toBe(409);
    expect(early.body.error).toBe("acknowledge_required");
    expect(keys(early)).toEqual(["closeout.callback_before_completion"]);
    expect(await count("select count(*) as n from project where callback_of_project_id = $1", [e.projectId])).toBe(0);
    await allStages(e.projectId);
    expect((await complete(e.projectId, "physical")).status).toBe(201);
    const k = key("cb");
    const made = await w.request(w.ownerA, "POST", at(e.projectId, "/callbacks"), { idempotencyKey: k, ...body });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const cb = made.body.callback.id as string;
    const row = (await w.pool.query("select callback_of_project_id, callback_of_version_id, property_id, work_type, accountable_user_id from project where id = $1", [cb])).rows[0];
    const orig = (await w.pool.query("select property_id, work_type from project where id = $1", [e.projectId])).rows[0];
    // A17: a callback job starts on Leads in the step log.
    expect((await w.pool.query("select step from project_step_entered where project_id = $1 order by seq", [cb])).rows.map((r) => r.step)).toEqual(["leads"]);
    expect(row.callback_of_project_id).toBe(e.projectId);
    expect(row.callback_of_version_id).toBe(e.versionId);
    expect(row.property_id).toBe(orig.property_id);
    expect(row.work_type).toBe(orig.work_type);
    expect(row.accountable_user_id).toBe(w.ownerA.userId);
    expect((await read(e.projectId)).body.callbacks.map((c: { id: string }) => c.id)).toEqual([cb]);
    const quote = await w.request(w.ownerA, "POST", `/api/projects/${cb}/quote-versions`, { idempotencyKey: key("q"), pricing: { mode: "final-entered", total: "100.00" }, expectedHeadVersionId: null });
    expect(quote.status, JSON.stringify(quote.body)).toBe(409);
    expect(quote.body.error).toBe("callback_no_charge");
    const cost = await w.request(w.ownerA, "POST", `/api/projects/${cb}/cost-entries`, {
      idempotencyKey: key("ce"), lineKey: "callback-labor", state: "estimated", amount: "75.00", postsToProjectId: e.projectId,
    });
    expect(cost.status, JSON.stringify(cost.body)).toBe(201);
    expect(await count("select count(*) as n from cost_entry where posts_to_project_id = $1", [e.projectId])).toBe(1);
  });

  it("f. roles: Estimator and Crew get 403 on every closeout route; another company gets 404", async () => {
    const e = await executedAt(w, "10000.00");
    const reqs: Array<[string, string, unknown?]> = [
      ["GET", at(e.projectId)],
      ["POST", `/api/projects/${e.projectId}/punch-items`, { idempotencyKey: key("x"), text: "t", status: "open" }],
      ["POST", at(e.projectId, "-checks"), { idempotencyKey: key("x"), lineKey: "cleanup", done: true }],
      ["POST", at(e.projectId, "/completion"), { idempotencyKey: key("x"), kind: "physical", completedOn: "2026-01-02" }],
      ["POST", at(e.projectId, "/callbacks"), { idempotencyKey: key("x"), nextAction: "n" }],
    ];
    // A14: Sales read the closeout page (the design's table: "Read; follow-up call and review request draft") and write none of it.
    for (const m of [w.estimatorA, w.crewA]) {
      for (const [method, path, b] of reqs) expect((await w.request(m, method, path, b)).status, `${method} ${path}`).toBe(m === w.estimatorA && method === "GET" ? 200 : 403);
    }
    for (const [method, path, b] of reqs) expect((await w.request(w.ownerB, method, path, b)).status, `${method} ${path}`).toBe(404);
    expect((await w.request(null, "GET", at(e.projectId))).status).toBe(401);
    expect(await count("select count(*) as n from punch_item where project_id = $1", [e.projectId])).toBe(0);
  });

  it("g. replays add no row; the same key with another body is key_reused; checks keep the latest row per line", async () => {
    const e = await executedAt(w, "10000.00");
    await allStages(e.projectId);
    const pb = { idempotencyKey: key("rp"), text: "Synthetic: touch up flashing paint", status: "open" };
    const p1 = await punch(e.projectId, pb);
    expect(p1.status).toBe(201);
    const p2 = await punch(e.projectId, pb);
    expect(p2.status).toBe(200);
    expect(p2.body.item.id).toBe(p1.body.item.id);
    expect(await count("select count(*) as n from punch_item where project_id = $1", [e.projectId])).toBe(1);
    expect((await punch(e.projectId, { ...pb, text: "Synthetic: another" })).body.error).toBe("key_reused");

    const cb = { idempotencyKey: key("ck"), lineKey: "cleanup", done: true, note: "Synthetic: yard swept" };
    const c1 = await w.request(w.ownerA, "POST", at(e.projectId, "-checks"), cb);
    expect(c1.status, JSON.stringify(c1.body)).toBe(201);
    const c2 = await w.request(w.ownerA, "POST", at(e.projectId, "-checks"), cb);
    expect(c2.status).toBe(200);
    expect(c2.body.check.id).toBe(c1.body.check.id);
    expect((await w.request(w.ownerA, "POST", at(e.projectId, "-checks"), { ...cb, done: false })).body.error).toBe("key_reused");
    const later = await w.request(w.ownerA, "POST", at(e.projectId, "-checks"), { idempotencyKey: key("ck"), lineKey: "cleanup", done: false });
    expect(later.status).toBe(201);
    const latest = (await read(e.projectId)).body.checks;
    expect(latest.filter((c: { lineKey: string }) => c.lineKey === "cleanup")).toHaveLength(1);
    expect(latest.find((c: { lineKey: string }) => c.lineKey === "cleanup").done).toBe(false);
    expect(latest.find((c: { lineKey: string }) => c.lineKey === "cleanup").by).toBe(w.ownerA.userId);
    // evidence is both or neither; an unknown line is refused
    expect((await w.request(w.ownerA, "POST", at(e.projectId, "-checks"), { idempotencyKey: key("ck"), lineKey: "cleanup", done: true, evidenceTable: "photo" })).status).toBe(400);
    expect((await w.request(w.ownerA, "POST", at(e.projectId, "-checks"), { idempotencyKey: key("ck"), lineKey: "nope", done: true })).status).toBe(400);
    const ev = await w.request(w.ownerA, "POST", at(e.projectId, "-checks"), { idempotencyKey: key("ck"), lineKey: "stage_photos", done: true, evidenceTable: "photo", evidenceId: randomUUID() });
    expect(ev.status, JSON.stringify(ev.body)).toBe(201);

    expect((await punch(e.projectId, { text: pb.text, status: "done", supersedesId: p1.body.item.id })).status).toBe(201);
    const k = key("pc");
    const d1 = await complete(e.projectId, "physical", w.ownerA, k);
    expect(d1.status).toBe(201);
    const d2 = await complete(e.projectId, "physical", w.ownerA, k);
    expect(d2.status).toBe(200);
    expect(d2.body.record.id).toBe(d1.body.record.id);
    expect((await complete(e.projectId, "paperwork", w.ownerA, k)).body.error).toBe("key_reused");
    expect(await count("select count(*) as n from completion_record where project_id = $1", [e.projectId])).toBe(1);

    const cbBody = { idempotencyKey: key("cbk"), nextAction: "Synthetic: callback visit", nextActionDue: "2026-12-02" };
    const k1 = await w.request(w.ownerA, "POST", at(e.projectId, "/callbacks"), cbBody);
    expect(k1.status, JSON.stringify(k1.body)).toBe(201);
    const k2 = await w.request(w.ownerA, "POST", at(e.projectId, "/callbacks"), cbBody);
    expect(k2.status).toBe(200);
    expect(k2.body.callback.id).toBe(k1.body.callback.id);
    expect((await w.request(w.ownerA, "POST", at(e.projectId, "/callbacks"), { ...cbBody, nextAction: "Synthetic: other" })).body.error).toBe("key_reused");
    expect(await count("select count(*) as n from project where callback_of_project_id = $1", [e.projectId])).toBe(1);
  });
  // ---- A12a round 1 (2026-11-29)
  const day = async (plus: number) =>
    (await w.pool.query<{ d: string }>("select to_char((now() at time zone time_zone)::date + $2::int, 'YYYY-MM-DD') as d from company where id = $1", [w.companyA, plus])).rows[0]!.d;
  const physicalOn = async (id: string, completedOn: unknown, extra: Record<string, unknown> = {}) =>
    w.request(w.ownerA, "POST", at(id, "/completion"), { idempotencyKey: key("phys"), kind: "physical", completedOn, ...extra });

  it("i. the completion day is entered: required, a real day, not in the future; a correction names the head and only moves earlier", async () => {
    const e = await executedAt(w, "10000.00");
    await backdateExecution(w, e.agreementId, 20);
    await allStages(e.projectId);
    for (const bad of [undefined, null, "2026-13-01", "tomorrow", 20261101]) {
      const r = await physicalOn(e.projectId, bad);
      expect([r.status, r.body.error], String(bad)).toEqual([400, "invalid"]);
    }
    const future = await physicalOn(e.projectId, await day(1));
    expect([future.status, future.body.error]).toEqual([409, "completed_on_future"]);
    // recorded now, finished three days ago: the record keeps both
    const made = await physicalOn(e.projectId, await day(-3));
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect(made.body.record.completedOn).toBe(await day(-3));
    expect((await read(e.projectId)).body.records.physical).toMatchObject({ completedOn: await day(-3), supersedesId: null });
    // a second record without the head is refused; a later or equal day is not an improvement; a stale head is moved
    expect((await physicalOn(e.projectId, await day(-5))).body.error).toBe("already_recorded");
    const same = await physicalOn(e.projectId, await day(-3), { supersedesId: made.body.record.id });
    expect([same.status, same.body.error]).toEqual([409, "completed_on_not_earlier"]);
    const later = await physicalOn(e.projectId, await day(-1), { supersedesId: made.body.record.id });
    expect([later.status, later.body.error]).toEqual([409, "completed_on_not_earlier"]);
    const stale = await physicalOn(e.projectId, await day(-5), { supersedesId: randomUUID() });
    expect([stale.status, stale.body.error]).toEqual([409, "completion_moved"]);
    const fix = await physicalOn(e.projectId, await day(-5), { supersedesId: made.body.record.id });
    expect(fix.status, JSON.stringify(fix.body)).toBe(201);
    expect(fix.body.record.supersedesId).toBe(made.body.record.id);
    // the current record is the correction; the first stays on file
    const view = await read(e.projectId);
    expect(view.body.records.physical).toMatchObject({ id: fix.body.record.id, completedOn: await day(-5) });
    expect(view.body.flags.physical).toBe(true);
    expect(await count("select count(*) as n from completion_record where project_id = $1 and kind = 'physical'", [e.projectId])).toBe(2);
    // a correction is not blocked by a punch item opened since, and a day is not before the first work day
    expect((await punch(e.projectId, { text: "Synthetic: later punch", status: "open" })).status).toBe(201);
    expect((await physicalOn(e.projectId, await day(-6), { supersedesId: fix.body.record.id })).status).toBe(201);
    // paperwork and closed carry no day
    expect((await w.request(w.ownerA, "POST", at(e.projectId, "/completion"), { idempotencyKey: key("pw"), kind: "paperwork", completedOn: await day(-1) })).status).toBe(400);
  });

  it("j. a callback closes on its own rule: its physical completion, and its permit only if it has one; no paid rule, paperwork, certificate or warranty", async () => {
    const e = await executedAt(w, "10000.00");
    await allStages(e.projectId);
    expect((await complete(e.projectId, "physical")).status).toBe(201);
    const made = await w.request(w.ownerA, "POST", at(e.projectId, "/callbacks"), { idempotencyKey: key("cb"), nextAction: "Synthetic: look at the porch flashing" });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const cb = made.body.callback.id as string;
    await setYears(null);
    const view = await read(cb);
    expect(view.body.callback).toBe(true);
    expect(view.body.flags.paid.known).toBe(false);
    // its own completion first
    expect(view.body.closeAllowed.reasons.map((r: { code: string }) => r.code)).toEqual(["physical_missing"]);
    const early = await complete(cb, "closed");
    expect([early.status, early.body.error]).toEqual([409, "acknowledge_required"]);
    expect(keys(early)).toEqual(["closeout.physical_missing"]);
    await allStages(cb);
    expect((await complete(cb, "physical")).status).toBe(201);
    // a permit it has must have passed
    const pulled = await w.request(w.ownerA, "POST", `/api/projects/${cb}/permits`, { idempotencyKey: key("permit"), expectedCurrentPermitId: null, permitRequired: "yes", status: "pulled" });
    expect(pulled.status, JSON.stringify(pulled.body)).toBe(201);
    const refused = await complete(cb, "closed");
    expect([refused.status, refused.body.error]).toEqual([409, "permit_final_not_passed"]);
    expect((await read(cb)).body.closeAllowed.reasons.map((r: { code: string }) => r.code)).toEqual(["permit_final_not_passed"]);
    const waived = await w.request(w.ownerA, "POST", `/api/projects/${cb}/permits`, { idempotencyKey: key("permit"), expectedCurrentPermitId: pulled.body.permit.id, permitRequired: "no", noPermitReason: "Synthetic: no permit on this job" });
    expect(waived.status, JSON.stringify(waived.body)).toBe(201);
    const closed = await complete(cb, "closed");
    expect(closed.status, JSON.stringify(closed.body)).toBe(201);
    expect((await read(cb)).body.closeAllowed).toEqual({ ok: true });
    expect(await count("select count(*) as n from closeout_document where project_id = $1", [cb])).toBe(0);
    // an ordinary job is unchanged: no agreement paid, no paperwork, still not closable
    expect((await complete(e.projectId, "closed")).status).toBe(409);
  });

  it("k. closing needs the certificate and warranty of the current contract version: a change accepted after the paperwork lists them again", async () => {
    const e = await executedAt(w, "10000.00");
    await schedule(e);
    await payAll(e);
    await allStages(e.projectId);
    expect((await complete(e.projectId, "physical")).status).toBe(201);
    await bothDocs(e);
    expect((await complete(e.projectId, "paperwork")).status).toBe(201);
    await setYears(7);
    await noPermit(e.projectId);
    expect((await read(e.projectId)).body.closeAllowed).toEqual({ ok: true });
    await asMember(w, w.ownerA, async (c: pg.PoolClient) => {
      const v = await rawChangeVersion(c, { rootVersionId: e.versionId, totalCents: e.totalCents + 100000n });
      await rawApproveChange(c, v.versionId);
      await acceptChange(c, v.versionId);
      await writeChangeSchedule(c, e.agreementId, v.versionId);
    });
    const view = await read(e.projectId);
    expect(view.body.closeAllowed.ok).toBe(false);
    expect(view.body.closeAllowed.reasons.map((r: { code: string }) => r.code).slice(0, 2)).toEqual(["certificate_missing", "warranty_missing"]);
    const closed = await complete(e.projectId, "closed");
    expect([closed.status, closed.body.error]).toEqual([409, "certificate_missing"]);
  });

  it("l. round 2: the completion day is not before the execution day; a correction to an earlier day makes the certificate stale and closing lists it", async () => {
    const e = await executedAt(w, "10000.00");
    await backdateExecution(w, e.agreementId, 10);
    await schedule(e);
    await payAll(e);
    await allStages(e.projectId);
    const early = await physicalOn(e.projectId, await day(-11));
    expect([early.status, early.body.error]).toEqual([409, "completed_on_before_start"]);
    const made = await physicalOn(e.projectId, await day(-1));
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    await bothDocs(e);
    expect((await complete(e.projectId, "paperwork")).status).toBe(201);
    await setYears(7);
    await noPermit(e.projectId);
    expect((await read(e.projectId)).body.closeAllowed).toEqual({ ok: true });
    // an earlier day is the safe direction, so it is taken, and the old certificate no longer counts
    const fix = await physicalOn(e.projectId, await day(-4), { supersedesId: made.body.record.id });
    expect(fix.status, JSON.stringify(fix.body)).toBe(201);
    const view = await read(e.projectId);
    expect(view.body.closeAllowed.ok).toBe(false);
    expect(view.body.closeAllowed.reasons.map((r: { code: string }) => r.code)).toEqual(["certificate_missing"]);
    const closed = await complete(e.projectId, "closed");
    expect([closed.status, closed.body.error]).toEqual([409, "certificate_missing"]);
  });

  it("m. round 2: a change accepted on a closed job asks to be acknowledged (gates2: 409 acknowledge_required with job_closed, no evidence written)", async () => {
    const e = await executedAt(w, "10000.00");
    await schedule(e);
    await payAll(e);
    await allStages(e.projectId);
    expect((await complete(e.projectId, "physical")).status).toBe(201);
    await bothDocs(e);
    expect((await complete(e.projectId, "paperwork")).status).toBe(201);
    await setYears(7);
    await noPermit(e.projectId);
    const pending = await asMember(w, w.ownerA, async (c: pg.PoolClient) => {
      const v = await rawChangeVersion(c, { rootVersionId: e.versionId, totalCents: e.totalCents + 100000n });
      await rawApproveChange(c, v.versionId);
      return v.versionId;
    });
    expect((await complete(e.projectId, "closed")).status).toBe(201);
    const { rows: rev } = await w.pool.query<{ revision: number }>("select revision from estimate_version where id = $1", [pending]);
    const r = await w.request(w.ownerA, "POST", `/api/quote-versions/${pending}/accept`, { revision: rev[0]!.revision, idempotencyKey: key("late"), returnFileId: randomUUID() });
    expect([r.status, r.body.error], JSON.stringify(r.body)).toEqual([409, "acknowledge_required"]);
    expect(r.body.warnings.map((x: { key: string }) => x.key)).toContain("change_order.accept_job_closed");
    expect((await w.pool.query("select state from estimate_version where id = $1", [pending])).rows[0].state).not.toBe("accepted");
  });

  it("p. each warned rule proceeds once acknowledged: the press is recorded and the job's History lists it", async () => {
    const e = await executedAt(w, "10000.00");
    await backdateExecution(w, e.agreementId, 20);
    // no stage photos but one, and an open punch item: two warnings in one answer
    await addPhoto(e.projectId, "before_work");
    expect((await punch(e.projectId, { text: "Synthetic: touch up the trim", status: "open" })).status).toBe(201);
    const body = { kind: "physical", completedOn: await day(0) };
    // the screen sends the same request again, so the key stays the same: the press belongs to this request
    const k = key("p");
    const first = await w.request(w.ownerA, "POST", at(e.projectId, "/completion"), { idempotencyKey: k, ...body });
    expect([first.status, first.body.error]).toEqual([409, "acknowledge_required"]);
    expect(keys(first).sort()).toEqual(["closeout.missing_stage_photo", "closeout.punch_open"]);
    expect(await count("select count(*) as n from completion_record where project_id = $1", [e.projectId])).toBe(0);
    expect(await count("select count(*) as n from warning_ack where project_id = $1", [e.projectId])).toBe(0);
    const done = await w.request(w.ownerA, "POST", at(e.projectId, "/completion"), { idempotencyKey: k, ...body, acknowledge: prints(first) });
    expect(done.status, JSON.stringify(done.body)).toBe(201);
    expect(await count("select count(*) as n from completion_record where project_id = $1 and kind = 'physical'", [e.projectId])).toBe(1);
    expect(await count("select count(*) as n from warning_ack where project_id = $1", [e.projectId])).toBe(2);
    const history = await w.request(w.ownerA, "GET", `/api/projects/${e.projectId}/history`);
    expect(JSON.stringify(history.body)).toContain("Warning acknowledged");
    // the same request again is a replay, not a new record and no new question
    const again = await w.request(w.ownerA, "POST", at(e.projectId, "/completion"), { idempotencyKey: k, ...body });
    expect([again.status, again.body.replayed]).toEqual([200, true]);
    // a callback before the original is physically complete: the subject is the original job
    const h = await executedAt(w, "10000.00");
    const cbBody = { nextAction: "Synthetic: look at the ridge", nextActionDue: "2026-12-01" };
    const cbKey = key("cb");
    const early = await w.request(w.ownerA, "POST", at(h.projectId, "/callbacks"), { idempotencyKey: cbKey, ...cbBody });
    expect(early.status).toBe(409);
    const made = await w.request(w.ownerA, "POST", at(h.projectId, "/callbacks"), { idempotencyKey: cbKey, ...cbBody, acknowledge: prints(early) });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect(await count("select count(*) as n from warning_ack where project_id = $1 and warning_key = 'closeout.callback_before_completion'", [h.projectId])).toBe(1);
  });

  it("q. a press covers only its own request: a second callback before completion asks again, a replay does not, and a press from another request is no press", async () => {
    const e = await executedAt(w, "10000.00");
    const cb = (k: string, extra: Record<string, unknown> = {}) =>
      w.request(w.ownerA, "POST", at(e.projectId, "/callbacks"), { idempotencyKey: k, nextAction: "Synthetic: look at the flashing", nextActionDue: "2026-12-01", ...extra });
    const warnKey = "closeout.callback_before_completion";
    const acks = () => count("select count(*) as n from warning_ack where project_id = $1 and warning_key = $2", [e.projectId, warnKey]);
    const k1 = key("cb");
    const ask1 = await cb(k1);
    expect([ask1.status, keys(ask1)]).toEqual([409, [warnKey]]);
    expect((await cb(k1, { acknowledge: prints(ask1) })).status).toBe(201);
    expect(await acks()).toBe(1);
    // a second, different callback on the same job asks for its own press
    const k2 = key("cb");
    const ask2 = await cb(k2);
    expect([ask2.status, ask2.body.error, keys(ask2)]).toEqual([409, "acknowledge_required", [warnKey]]);
    expect(prints(ask2)).not.toEqual(prints(ask1));
    // the first request's press does not stand in for the second's
    const borrowed = await cb(k2, { acknowledge: prints(ask1) });
    expect([borrowed.status, borrowed.body.error]).toEqual([409, "acknowledge_required"]);
    expect(await count("select count(*) as n from project where callback_of_project_id = $1", [e.projectId])).toBe(1);
    expect((await cb(k2, { acknowledge: prints(ask2) })).status).toBe(201);
    expect(await acks()).toBe(2);
    expect(await count("select count(*) as n from project where callback_of_project_id = $1", [e.projectId])).toBe(2);
    // a replay of the first request asks nothing
    const replay = await cb(k1);
    expect([replay.status, replay.body.replayed]).toEqual([200, true]);
    expect(await acks()).toBe(2);
  });

  it("r. a completion's press is for its own request: the stage-photo warning of another key is a new question", async () => {
    const e = await executedAt(w, "10000.00");
    await addPhoto(e.projectId, "before_work");
    const body = { kind: "physical", completedOn: await day(0) };
    const send = (k: string, extra: Record<string, unknown> = {}) => w.request(w.ownerA, "POST", at(e.projectId, "/completion"), { idempotencyKey: k, ...body, ...extra });
    const k1 = key("p");
    const k2 = key("p");
    const ask1 = await send(k1);
    const ask2 = await send(k2);
    expect([ask1.status, keys(ask1), ask2.status, keys(ask2)]).toEqual([409, ["closeout.missing_stage_photo"], 409, ["closeout.missing_stage_photo"]]);
    expect(prints(ask2)).not.toEqual(prints(ask1));
    // a press for the first request is not one for the second
    const borrowed = await send(k2, { acknowledge: prints(ask1) });
    expect([borrowed.status, borrowed.body.error]).toEqual([409, "acknowledge_required"]);
    expect(await count("select count(*) as n from warning_ack where project_id = $1", [e.projectId])).toBe(0);
    expect((await send(k1, { acknowledge: prints(ask1) })).status).toBe(201);
    expect(await count("select count(*) as n from warning_ack where project_id = $1 and warning_key = 'closeout.missing_stage_photo'", [e.projectId])).toBe(1);
    const replay = await send(k1);
    expect([replay.status, replay.body.replayed]).toEqual([200, true]);
  });
});
