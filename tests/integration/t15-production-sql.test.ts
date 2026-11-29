import { createHash, randomUUID } from "node:crypto";

import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { attemptWithMessage, readyToExecute } from "./agreement-helpers";
import { hasDatabase, newProject, type Member, type World } from "./helpers";
import { asMember, executedAgreement, paymentsWorld, type ExecutedAgreement } from "./payment-sql-helpers";
import { md5Rows, rawApproveChange, rawChangeVersion, acceptChange } from "./t15-sql-helpers";

// T15 (CG7, CG8, FX11, A20): production records, migration 029. Raw SQL as rooftec_app through the signed tenant
// context. Every table is append-only; schedule and work-order chains move one row at a time. Every value is synthetic.

type Row = Record<string, unknown>;

describe.skipIf(!hasDatabase)("T15: production records (migration 029)", () => {
  let w: World;
  let exec: ExecutedAgreement;
  const hash = createHash("sha256").update("synthetic").digest("hex");
  const k = () => `prod-${randomUUID()}`;
  const owner = <T>(fn: (c: pg.PoolClient) => Promise<T>) => asMember(w, w.ownerA, fn);
  const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

  const build = (table: string, row: Row) => {
    const r: Row = { company_id: w.companyA, idempotency_key: k(), request_sha256: hash, ...row };
    const cols = Object.keys(r);
    return [`insert into ${table} (${cols.join(", ")}) values (${cols.map((_, i) => `$${i + 1}`).join(", ")}) returning id`, Object.values(r)] as const;
  };
  // A permit names the record it replaces; unless a test names one, it replaces the project's current permit.
  const permitHead = async (projectId: string) =>
    (await w.pool.query<{ id: string }>(
      "select id from permit p where project_id = $1 and not exists (select 1 from permit n where n.supersedes_id = p.id)", [projectId],
    )).rows[0]?.id ?? null;
  const withHead = async (table: string, row: Row): Promise<Row> =>
    table === "permit" && !("supersedes_id" in row) ? { ...row, supersedes_id: await permitHead(row.project_id as string) } : row;
  const add = async (m: Member, table: string, row: Row) => {
    const [sql, p] = build(table, await withHead(table, row));
    return asMember(w, m, async (c) => (await c.query<{ id: string }>(sql, [...p])).rows[0]!.id);
  };
  const tryAdd = async (m: Member, table: string, row: Row) => {
    const [sql, p] = build(table, await withHead(table, row));
    return asMember(w, m, (c) => attemptWithMessage(c, sql, [...p]));
  };
  const setGrant = (on: boolean) =>
    w.pool.query("update membership set readiness_grant = $1 where company_id = $2 and user_id = $3", [on, w.companyA, w.estimatorA.userId]);

  const addCrew = (name: string, userId: string | null = null) => add(w.ownerA, "crew_member", { display_name: name, user_id: userId });
  const deactivate = (id: string) => owner((c) => c.query("update crew_member set active = false where id = $1", [id]));
  const addDoc = (projectId: string) =>
    add(w.ownerA, "job_document", { project_id: projectId, kind: "inspection_document", blob_key: `blob/${randomUUID()}`, sha256: hash, media_type: "application/pdf", byte_size: 100 });
  let streetNo = 100;
  const freshProject = async () => (await newProject(w, w.ownerA, `${(streetNo += 1)} Production Test Ave`)).projectId;

  const sched = (projectId: string, row: Row = {}) => ({
    project_id: projectId, kind: "install", starts_on: "2026-12-01", ends_on: "2026-12-02", status: "tentative", ...row,
  });
  const wo = (n: number, extra: Row = {}) => JSON.stringify({ schema: "rooftec.work-order/1", number: n, ...extra });
  const woRow = (e: ExecutedAgreement, n: number, supersedes: string | null, over: Row = {}, content?: string) => {
    const json = content ?? wo(n, { scope: [{ text: "separate the ridge", unit: "squares", quantity: 24 }] });
    return {
      project_id: e.projectId, agreement_id: e.agreementId, number: n, supersedes_id: supersedes, contract_version_id: e.versionId,
      schema: "rooftec.work-order/1", content_json: json, content_sha256: sha(json), ...over,
    };
  };
  const headOf = async (projectId: string) =>
    (await w.pool.query<{ id: string; number: number }>(
      "select id, number from work_order_version v where project_id = $1 and not exists (select 1 from work_order_version n where n.supersedes_id = v.id)", [projectId],
    )).rows[0]!;

  beforeAll(async () => {
    w = await paymentsWorld("t15prod");
    exec = await executedAgreement(w);
  });
  afterAll(async () => w?.close());

  describe("readiness_signer", () => {
    it("1: true for Owner/Admin and a granted Estimator; false for an ungranted Estimator and Crew", async () => {
      const probe = (m: Member) => asMember(w, m, async (c) => (await c.query<{ s: boolean }>("select readiness_signer($1) as s", [w.companyA])).rows[0]!.s);
      await setGrant(false);
      expect(await probe(w.ownerA)).toBe(true);
      expect(await probe(w.estimatorA)).toBe(false);
      expect(await probe(w.crewA)).toBe(false);
      await setGrant(true);
      expect(await probe(w.estimatorA)).toBe(true);
      expect(await probe(w.crewA)).toBe(false);
      await setGrant(false);
    });
  });

  describe("schedule_entry", () => {
    it("2: the first entry has no prior; a later one supersedes the head, else RT409 schedule_moved", async () => {
      const p = await freshProject();
      const first = await add(w.ownerA, "schedule_entry", sched(p));
      expect(await tryAdd(w.ownerA, "schedule_entry", sched(p))).toMatch(/^RT409: schedule_moved:/);
      expect(await tryAdd(w.ownerA, "schedule_entry", sched(p, { supersedes_id: randomUUID() }))).toMatch(/^RT409: schedule_moved:|^23503:/);
      const second = await add(w.ownerA, "schedule_entry", sched(p, { supersedes_id: first, status: "confirmed", confirmation_note: "Customer confirmed by phone" }));
      expect(await tryAdd(w.ownerA, "schedule_entry", sched(p, { supersedes_id: first, starts_on: "2026-12-03", ends_on: "2026-12-03", reschedule_reason: "weather" }))).toMatch(/^RT409: schedule_moved:/);
      expect(await tryAdd(w.ownerA, "schedule_entry", sched(p, { supersedes_id: second, starts_on: "2026-12-03", ends_on: "2026-12-03", reschedule_reason: "weather" }))).toBe("no error");
      // a delivery chain is separate from the install chain
      expect(await tryAdd(w.ownerA, "schedule_entry", sched(p, { kind: "delivery" }))).toBe("no error");
    });

    it("3: a reschedule reason is required when dates or crew move or it is cancelled, and refused otherwise", async () => {
      const p = await freshProject();
      const crew = await addCrew("Synthetic Crew Sched");
      const first = await add(w.ownerA, "schedule_entry", sched(p));
      const moved = (o: Row) => sched(p, { supersedes_id: first, ...o });
      expect(await tryAdd(w.ownerA, "schedule_entry", moved({ starts_on: "2026-12-05", ends_on: "2026-12-06" }))).toMatch(/^23514: reschedule_reason/);
      expect(await tryAdd(w.ownerA, "schedule_entry", moved({ crew_member_id: crew }))).toMatch(/^23514: reschedule_reason/);
      expect(await tryAdd(w.ownerA, "schedule_entry", moved({ status: "cancelled" }))).toMatch(/^23514: reschedule_reason/);
      expect(await tryAdd(w.ownerA, "schedule_entry", moved({ status: "cancelled", reschedule_reason: "customer" }))).toBe("no error");
      expect(await tryAdd(w.ownerA, "schedule_entry", moved({ crew_member_id: crew, reschedule_reason: "crew" }))).toBe("no error");
      expect(await tryAdd(w.ownerA, "schedule_entry", moved({ starts_on: "2026-12-05", ends_on: "2026-12-06", reschedule_reason: "never" }))).toMatch(/^23514:/);
      // a confirmation of the same dates and crew has no reason; a first entry has none either
      const sameDates = moved({ status: "confirmed", confirmation_note: "Confirmed in writing" });
      expect(await tryAdd(w.ownerA, "schedule_entry", { ...sameDates, reschedule_reason: "weather" })).toMatch(/^23514: reschedule_reason/);
      expect(await tryAdd(w.ownerA, "schedule_entry", sameDates)).toBe("no error");
      expect(await tryAdd(w.ownerA, "schedule_entry", sched(await freshProject(), { reschedule_reason: "weather" }))).toMatch(/^23514: reschedule_reason/);
    });

    it("3b: bringing a cancelled entry back needs a reschedule reason, even with the same dates and crew", async () => {
      const p = await freshProject();
      const first = await add(w.ownerA, "schedule_entry", sched(p));
      const cancelled = await add(w.ownerA, "schedule_entry", sched(p, { supersedes_id: first, status: "cancelled", reschedule_reason: "weather" }));
      const back = { supersedes_id: cancelled, status: "confirmed", confirmation_note: "Confirmed again by phone" };
      expect(await tryAdd(w.ownerA, "schedule_entry", sched(p, back))).toMatch(/^23514: reschedule_reason/);
      expect(await tryAdd(w.ownerA, "schedule_entry", sched(p, { ...back, reschedule_reason: "customer" }))).toBe("no error");
    });

    it("4: confirmed without a note is refused (FX11); dates must be in order", async () => {
      const p = await freshProject();
      expect(await tryAdd(w.ownerA, "schedule_entry", sched(p, { status: "confirmed" }))).toMatch(/^23514:.*confirmed_has_note/);
      expect(await tryAdd(w.ownerA, "schedule_entry", sched(p, { status: "confirmed", confirmation_note: "   " }))).toMatch(/^23514:/);
      expect(await tryAdd(w.ownerA, "schedule_entry", sched(p, { starts_on: "2026-12-05", ends_on: "2026-12-04" }))).toMatch(/^23514:.*dates_in_order/);
      expect(await tryAdd(w.ownerA, "schedule_entry", sched(p, { status: "confirmed", confirmation_note: "Confirmed by text" }))).toBe("no error");
    });

    it("5: an inactive crew member is refused RT409 crew_inactive when a first entry or a crew change names them", async () => {
      const gone = await addCrew("Synthetic Crew Gone");
      await deactivate(gone);
      const p = await freshProject();
      expect(await tryAdd(w.ownerA, "schedule_entry", sched(p, { crew_member_id: gone }))).toMatch(/^RT409: crew_inactive:/);
      // assigning a new inactive crew member to an existing entry is refused too
      const first = await add(w.ownerA, "schedule_entry", sched(p));
      expect(await tryAdd(w.ownerA, "schedule_entry", sched(p, { supersedes_id: first, crew_member_id: gone, reschedule_reason: "crew" }))).toMatch(/^RT409: crew_inactive:/);
    });

    it("5b: cancelling an install whose crew member is now inactive succeeds; a non-cancel change that keeps them is not rechecked", async () => {
      const p = await freshProject();
      const crew = await addCrew("Synthetic Crew Left");
      const first = await add(w.ownerA, "schedule_entry", sched(p, { crew_member_id: crew }));
      await deactivate(crew);
      expect(await tryAdd(w.ownerA, "schedule_entry", sched(p, { supersedes_id: first, crew_member_id: crew, status: "cancelled", reschedule_reason: "crew" }))).toBe("no error");
    });

    it("5c: un-cancelling an install with the same crew member, now inactive, is refused RT409 crew_inactive", async () => {
      const p = await freshProject();
      const crew = await addCrew("Synthetic Crew Gone Later");
      const first = await add(w.ownerA, "schedule_entry", sched(p, { crew_member_id: crew }));
      const cancelled = await add(w.ownerA, "schedule_entry", sched(p, { supersedes_id: first, crew_member_id: crew, status: "cancelled", reschedule_reason: "crew" }));
      await deactivate(crew);
      expect(await tryAdd(w.ownerA, "schedule_entry", sched(p, { supersedes_id: cancelled, crew_member_id: crew, reschedule_reason: "back on" }))).toMatch(/^RT409: crew_inactive:/);
    });

    it("6: a confirmation document is a job document of the same project", async () => {
      const p = await freshProject();
      const other = await freshProject();
      const doc = await addDoc(p);
      const otherDoc = await addDoc(other);
      const row = (d: string) => sched(p, { status: "confirmed", confirmation_note: "Signed work authorisation", confirmation_document_id: d });
      expect(await tryAdd(w.ownerA, "schedule_entry", row(otherDoc))).toMatch(/^23514:/);
      expect(await tryAdd(w.ownerA, "schedule_entry", row(doc))).toBe("no error");
    });

    it("7: Crew and Estimator (even with the grant) are refused 42501", async () => {
      const p = await freshProject();
      await setGrant(true);
      expect(await tryAdd(w.crewA, "schedule_entry", sched(p))).toMatch(/^42501:/);
      expect(await tryAdd(w.estimatorA, "schedule_entry", sched(p))).toMatch(/^42501:/);
      await setGrant(false);
    });
  });

  describe("permit", () => {
    it("8: required 'yes' needs one of the six states; 'no' and 'unknown' forbid one; 'no' keeps its reason", async () => {
      const p = await freshProject();
      expect(await tryAdd(w.ownerA, "permit", { project_id: p, permit_required: "yes" })).toMatch(/^23514:.*status_with_required/);
      expect(await tryAdd(w.ownerA, "permit", { project_id: p, permit_required: "no", no_permit_reason: "Synthetic: repair only", status: "applied" })).toMatch(/^23514:.*status_with_required/);
      expect(await tryAdd(w.ownerA, "permit", { project_id: p, permit_required: "unknown", status: "drafted" })).toMatch(/^23514:.*status_with_required/);
      // the old state "inspected" is gone: the six signed states are drafted, applied, pulled, posted, inspection_scheduled, completed
      expect(await tryAdd(w.ownerA, "permit", { project_id: p, permit_required: "yes", status: "inspected" })).toMatch(/^23514:/);
      for (const status of ["drafted", "applied", "pulled", "posted", "inspection_scheduled", "completed"]) {
        expect(await tryAdd(w.ownerA, "permit", { project_id: p, permit_required: "yes", status }), status).toBe("no error");
      }
      expect(await tryAdd(w.ownerA, "permit", { project_id: p, permit_required: "yes", status: "applied", authority: "Synthetic City", fee_cents: 12500, card_fee_cents: 350, applied_on: "2026-11-01" })).toBe("no error");
      expect(await tryAdd(w.ownerA, "permit", { project_id: p, permit_required: "unknown" })).toBe("no error");
      expect(await tryAdd(w.ownerA, "permit", { project_id: p, permit_required: "yes", status: "applied", fee_cents: -1 })).toMatch(/^23514:/);
      expect(await tryAdd(w.ownerA, "permit", { project_id: p, permit_required: "yes", status: "applied", card_fee_cents: -1 })).toMatch(/^23514:/);
    });

    it("9: 'No permit needed' needs a reason; every permit write is the Owner/Admin's: an Estimator, with or without the grant, and Crew get 42501", async () => {
      const p = await freshProject();
      expect(await tryAdd(w.ownerA, "permit", { project_id: p, permit_required: "no" })).toMatch(/^23514:.*reason_with_no/);
      expect(await tryAdd(w.ownerA, "permit", { project_id: p, permit_required: "no", no_permit_reason: "   " })).toMatch(/^23514:/);
      expect(await tryAdd(w.ownerA, "permit", { project_id: p, permit_required: "yes", status: "applied", no_permit_reason: "Synthetic: a reason with a permit" })).toMatch(/^23514:.*reason_with_no/);
      expect(await tryAdd(w.ownerA, "permit", { project_id: p, permit_required: "no", no_permit_reason: "Synthetic: repair under the threshold" })).toBe("no error");
      for (const grant of [false, true]) {
        await setGrant(grant);
        for (const row of [{ permit_required: "no", no_permit_reason: "Synthetic: reason" }, { permit_required: "yes", status: "drafted" }, { permit_required: "unknown" }]) {
          expect(await tryAdd(w.estimatorA, "permit", { project_id: p, ...row }), `estimator grant ${grant} ${JSON.stringify(row)}`).toMatch(/^42501:/);
          expect(await tryAdd(w.crewA, "permit", { project_id: p, ...row }), `crew grant ${grant}`).toMatch(/^42501:/);
        }
      }
      await setGrant(false);
    });

    it("10a: a permit supersedes the current one: a stale or missing link is RT409 permit_moved, the first supersedes nothing, and two saves racing leave one", async () => {
      const p = await freshProject();
      expect(await tryAdd(w.ownerA, "permit", { project_id: p, permit_required: "unknown", supersedes_id: randomUUID() })).toMatch(/^RT409: permit_moved:/);
      const first = await add(w.ownerA, "permit", { project_id: p, permit_required: "unknown" });
      expect(await tryAdd(w.ownerA, "permit", { project_id: p, permit_required: "unknown", supersedes_id: null })).toMatch(/^RT409: permit_moved:/);
      const second = await add(w.ownerA, "permit", { project_id: p, permit_required: "yes", status: "applied", supersedes_id: first });
      expect(await tryAdd(w.ownerA, "permit", { project_id: p, permit_required: "yes", status: "pulled", supersedes_id: first }), "a stale base").toMatch(/^RT409: permit_moved:/);
      expect(await tryAdd(w.ownerA, "permit", { project_id: p, permit_required: "yes", status: "pulled", supersedes_id: second })).toBe("no error");
      // two saves that start together from the same current record: exactly one commits, whatever order they commit in
      const head = await permitHead(p);
      const results = await Promise.allSettled([1, 2, 3, 4].map((n) =>
        add(w.ownerA, "permit", { project_id: p, permit_required: "yes", status: "completed", fee_cents: n, supersedes_id: head })));
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      for (const r of results) if (r.status === "rejected") expect(String((r.reason as Error).message)).toMatch(/permit_moved/);
      const { rows } = await w.pool.query("select count(*)::int as n from permit p where project_id = $1 and not exists (select 1 from permit n where n.supersedes_id = p.id)", [p]);
      expect(rows[0].n, "one current permit").toBe(1);
    });

    it("10: no column of permit is a permit holder, owner, contractor or contact field", async () => {
      const { rows } = await w.pool.query<{ column_name: string }>("select column_name from information_schema.columns where table_name = 'permit' and table_schema = 'public'");
      expect(rows.length).toBeGreaterThan(15);
      for (const r of rows) expect(r.column_name).not.toMatch(/holder|owner|contractor|contact|phone|email/);
    });

    it("10b: a source line names a City value, a day and who confirmed it, and belongs to a recorded value; a posted-card photo and permit files are the job's own", async () => {
      const p = await freshProject();
      const row = { project_id: p, permit_required: "yes", status: "pulled", permit_number: "SYN-1" };
      const src = (o: object) => JSON.stringify(o);
      expect(await tryAdd(w.ownerA, "permit", { ...row, sources: src({ permitNumber: { on: "2026-11-20", confirmedBy: w.ownerA.userId } }) })).toBe("no error");
      expect(await tryAdd(w.ownerA, "permit", { ...row, sources: src({ fee: { on: "2026-11-20", confirmedBy: w.ownerA.userId } }) }), "a fee is never from the City").toMatch(/^23514:/);
      expect(await tryAdd(w.ownerA, "permit", { ...row, sources: src({ permitNumber: { on: "soon", confirmedBy: w.ownerA.userId } }) })).toMatch(/^23514:/);
      expect(await tryAdd(w.ownerA, "permit", { ...row, sources: src({ permitNumber: { on: "2026-11-20" } }) })).toMatch(/^23514:/);
      expect(await tryAdd(w.ownerA, "permit", { ...row, sources: src({ permitNumber: { confirmedBy: w.ownerA.userId } }) }), "a source with no day").toMatch(/^23514:/);
      expect(await tryAdd(w.ownerA, "permit", { ...row, permit_number: null, sources: src({ permitNumber: { on: "2026-11-20", confirmedBy: w.ownerA.userId } }) }), "a source for no value").toMatch(/^23514:/);
      // another job's photo and another job's file are refused; a Permit-kind file of this job is accepted
      const other = await freshProject();
      const foreign = await add(w.ownerA, "job_document", { project_id: other, kind: "permit", blob_key: `blob/${randomUUID()}`, sha256: hash, media_type: "application/pdf", byte_size: 100 });
      const wrongKind = await addDoc(p);
      const mine = await add(w.ownerA, "job_document", { project_id: p, kind: "permit", blob_key: `blob/${randomUUID()}`, sha256: hash, media_type: "application/pdf", byte_size: 100 });
      expect(await tryAdd(w.ownerA, "permit", { ...row, file_ids: [foreign] })).toMatch(/^23514:/);
      expect(await tryAdd(w.ownerA, "permit", { ...row, file_ids: [wrongKind] })).toMatch(/^23514:/);
      expect(await tryAdd(w.ownerA, "permit", { ...row, file_ids: [mine] })).toBe("no error");
      expect(await tryAdd(w.ownerA, "permit", { ...row, posted_card_photo_id: randomUUID() })).toMatch(/^23503:|^23514:/);
    });
  });

  describe("site_review (A20)", () => {
    it("11: an install entry by a signer; a delivery entry or another project's entry is refused; Crew and an ungranted Estimator get 42501", async () => {
      const p = await freshProject();
      const install = await add(w.ownerA, "schedule_entry", sched(p));
      const delivery = await add(w.ownerA, "schedule_entry", sched(p, { kind: "delivery" }));
      const otherInstall = await add(w.ownerA, "schedule_entry", sched(await freshProject()));
      const review = (e: string, o: Row = {}) => ({ project_id: p, schedule_entry_id: e, weather_ok: true, site_ok: true, ...o });
      expect(await tryAdd(w.ownerA, "site_review", review(delivery))).toMatch(/^23514:/);
      expect(await tryAdd(w.ownerA, "site_review", review(otherInstall))).toMatch(/^23514:/);
      expect(await tryAdd(w.ownerA, "site_review", review(install, { safety_note: "Ladder access clear" }))).toBe("no error");
      await setGrant(false);
      expect(await tryAdd(w.estimatorA, "site_review", review(install))).toMatch(/^42501:/);
      expect(await tryAdd(w.crewA, "site_review", review(install))).toMatch(/^42501:/);
      await setGrant(true);
      expect(await tryAdd(w.estimatorA, "site_review", review(install, { weather_ok: false }))).toBe("no error");
      await setGrant(false);
    });

    it("11b: a review of a superseded or a cancelled install entry is RT409 schedule_moved; the current confirmed entry is accepted", async () => {
      const p = await freshProject();
      const review = (e: string) => ({ project_id: p, schedule_entry_id: e, weather_ok: true, site_ok: true });
      const first = await add(w.ownerA, "schedule_entry", sched(p));
      const second = await add(w.ownerA, "schedule_entry", sched(p, { supersedes_id: first, status: "confirmed", confirmation_note: "Confirmed by phone" }));
      expect(await tryAdd(w.ownerA, "site_review", review(first)), "superseded").toMatch(/^RT409: schedule_moved:/);
      expect(await tryAdd(w.ownerA, "site_review", review(second))).toBe("no error");
      const third = await add(w.ownerA, "schedule_entry", sched(p, { supersedes_id: second, status: "cancelled", reschedule_reason: "weather" }));
      expect(await tryAdd(w.ownerA, "site_review", review(third)), "cancelled").toMatch(/^RT409: schedule_moved:/);
      expect(await tryAdd(w.ownerA, "site_review", review(second)), "superseded by the cancellation").toMatch(/^RT409: schedule_moved:/);
    });
  });

  describe("work_order_version", () => {
    it("12: the first version is number 1 bound to the contract version; a key or '$' that names money is refused, ordinary words pass", async () => {
      const first = await add(w.ownerA, "work_order_version", woRow(exec, 1, null));
      expect(first).toBeTruthy();
      const bad = async (e: Row) => tryAdd(w.ownerA, "work_order_version", woRow(exec, 2, first, {}, wo(2, e)));
      expect(await bad({ unitCents: 100 })).toMatch(/^23514:.*no_money/);
      expect(await bad({ total: "x" })).toMatch(/^23514:.*no_money/);
      expect(await bad({ nested: { "Unit Price": 1 } })).toMatch(/^23514:.*no_money/);
      expect(await bad({ note: "costs $5" })).toMatch(/^23514:.*no_money/);
      expect(await bad({ note: "separate the ridge cap from the starter" })).toBe("no error");
    });

    it("13: the content is a JSON object naming the schema and the row's own number; the hash is of the text", async () => {
      const first = await headOf(exec.projectId);
      const row = (content: string, over: Row = {}) => woRow(exec, first.number + 1, first.id, over, content);
      expect(await tryAdd(w.ownerA, "work_order_version", row("not json"))).toMatch(/^23514:/);
      expect(await tryAdd(w.ownerA, "work_order_version", row("[1,2]"))).toMatch(/^23514:/);
      expect(await tryAdd(w.ownerA, "work_order_version", row(JSON.stringify({ schema: "other/1", number: first.number + 1 })))).toMatch(/^23514:/);
      expect(await tryAdd(w.ownerA, "work_order_version", row(wo(first.number + 5)))).toMatch(/^23514:/);
      expect(await tryAdd(w.ownerA, "work_order_version", row(wo(first.number + 1), { content_sha256: hash }))).toMatch(/^23514:.*content_hash/);
    });

    it("14: a contract version that is not the contract version is RT409 contract_version_moved", async () => {
      const h = await headOf(exec.projectId);
      expect(await tryAdd(w.ownerA, "work_order_version", woRow(exec, h.number + 1, h.id, { contract_version_id: randomUUID() }))).toMatch(/^RT409: contract_version_moved:/);
    });

    it("15: the chain moves one version at a time, else RT409 work_order_moved", async () => {
      const p2 = await executedAgreement(w);
      expect(await tryAdd(w.ownerA, "work_order_version", woRow(p2, 2, null))).toMatch(/^RT409: work_order_moved:/);
      const v1 = await add(w.ownerA, "work_order_version", woRow(p2, 1, null));
      expect(await tryAdd(w.ownerA, "work_order_version", woRow(p2, 1, null))).toMatch(/^RT409: work_order_moved:/);
      expect(await tryAdd(w.ownerA, "work_order_version", woRow(p2, 3, v1))).toMatch(/^RT409: work_order_moved:/);
      expect(await tryAdd(w.ownerA, "work_order_version", woRow(p2, 2, null))).toMatch(/^RT409: work_order_moved:/);
      expect(await tryAdd(w.ownerA, "work_order_version", woRow(p2, 2, v1))).toBe("no error");
    });

    it("16: an agreement that is not executed, or not the project's, is refused", async () => {
      const r = await readyToExecute(w);
      const approved = { ...exec, projectId: r.projectId, agreementId: r.agreement.id, versionId: r.versionId };
      expect(await tryAdd(w.ownerA, "work_order_version", woRow(approved, 1, null))).toMatch(/^RT409: not_executed:/);
      expect(await tryAdd(w.ownerA, "work_order_version", woRow(exec, 1, null, { project_id: r.projectId }))).toMatch(/^23514:/);
    });

    it("17: Estimator (even with the grant) and Crew are refused 42501", async () => {
      const p3 = await executedAgreement(w);
      await setGrant(true);
      expect(await tryAdd(w.estimatorA, "work_order_version", woRow(p3, 1, null))).toMatch(/^42501:/);
      expect(await tryAdd(w.crewA, "work_order_version", woRow(p3, 1, null))).toMatch(/^42501:/);
      await setGrant(false);
    });

    it("18: after a change order v2 is accepted the old work order is untouched and a new version must name v2", async () => {
      const e = await executedAgreement(w);
      const v1 = await add(w.ownerA, "work_order_version", woRow(e, 1, null));
      const rows = "select * from work_order_version where project_id = $1";
      const before = await owner((c) => md5Rows(c, rows, [e.projectId]));
      const v2 = await owner(async (c) => {
        const chg = await rawChangeVersion(c, { rootVersionId: e.versionId, totalCents: e.totalCents + 50000n, lines: [{ text: "Extra decking", cents: 50000n }] });
        await rawApproveChange(c, chg.versionId);
        await acceptChange(c, chg.versionId);
        return chg.versionId;
      });
      expect(await owner((c) => md5Rows(c, rows, [e.projectId]))).toBe(before);
      expect(await tryAdd(w.ownerA, "work_order_version", woRow(e, 2, v1))).toMatch(/^RT409: contract_version_moved:/);
      expect(await tryAdd(w.ownerA, "work_order_version", woRow(e, 2, v1, { contract_version_id: v2 }))).toBe("no error");
    });
  });

  describe("work_order_acceptance", () => {
    let e: ExecutedAgreement;
    let v1: string;
    let cm1: string;
    let cm2: string;
    const decide = (m: Member, version: string, member: string, over: Row = {}) =>
      ({ m, row: { work_order_version_id: version, crew_member_id: member, decision: "accepted", typed_name: "Synthetic Crew One", on_behalf: false, ...over } });
    const tryDecide = (m: Member, version: string, member: string, over: Row = {}) => tryAdd(m, "work_order_acceptance", decide(m, version, member, over).row);

    beforeAll(async () => {
      e = await executedAgreement(w);
      v1 = await add(w.ownerA, "work_order_version", woRow(e, 1, null));
      cm1 = await addCrew("Synthetic Crew Accept", w.crewA.userId);
      cm2 = await addCrew("Synthetic Crew Other");
      await w.pool.query("insert into crew_assignment (company_id, project_id, user_id, assigned_by) values ($1, $2, $3, $4)", [w.companyA, e.projectId, w.crewA.userId, w.ownerA.userId]);
    });

    it("19: Crew decides only for its own crew member on an assigned project, with on_behalf false", async () => {
      expect(await tryDecide(w.crewA, v1, cm2)).toMatch(/^42501:/);
      expect(await tryDecide(w.crewA, v1, cm1, { on_behalf: true })).toMatch(/^42501:/);
      expect(await tryDecide(w.ownerA, v1, cm1, { on_behalf: false })).toMatch(/^42501:/);
      // a job Crew is not assigned to
      const other = await headOf(exec.projectId);
      expect(await tryDecide(w.crewA, other.id, cm1)).toMatch(/^42501:/);
      expect(await add(w.crewA, "work_order_acceptance", decide(w.crewA, v1, cm1).row)).toBeTruthy();
    });

    it("20: Owner/Admin decides only with on_behalf true; Estimator is always refused", async () => {
      await setGrant(true);
      expect(await tryDecide(w.estimatorA, v1, cm2, { on_behalf: true })).toMatch(/^42501:/);
      expect(await tryDecide(w.estimatorA, v1, cm2, { on_behalf: false })).toMatch(/^42501:/);
      await setGrant(false);
      expect(await add(w.ownerA, "work_order_acceptance", decide(w.ownerA, v1, cm2, { on_behalf: true, typed_name: "Synthetic Crew Other" }).row)).toBeTruthy();
    });

    it("21: a second decision by the same member on the same version is refused; a rejection needs a reason", async () => {
      expect(await tryDecide(w.crewA, v1, cm1)).toMatch(/^23505:/);
      const cm3 = await addCrew("Synthetic Crew Third");
      expect(await tryDecide(w.ownerA, v1, cm3, { on_behalf: true, decision: "rejected" })).toMatch(/^23514:.*reason_when_rejected/);
      expect(await tryDecide(w.ownerA, v1, cm3, { on_behalf: true, decision: "accepted", reason: "why" })).toMatch(/^23514:.*reason_when_rejected/);
      expect(await tryDecide(w.ownerA, v1, cm3, { on_behalf: true, decision: "rejected", reason: "Schedule conflict" })).toBe("no error");
      await deactivate(cm3);
    });

    it("22: a decision on a superseded version is RT409 work_order_superseded; v2 is decided again; an inactive member is refused", async () => {
      const v2 = await add(w.ownerA, "work_order_version", woRow(e, 2, v1));
      expect(await tryDecide(w.ownerA, v1, cm2, { on_behalf: true, decision: "rejected", reason: "late" })).toMatch(/^RT409: work_order_superseded:/);
      expect(await tryDecide(w.crewA, v1, cm1)).toMatch(/^RT409: work_order_superseded:/);
      expect(await tryDecide(w.crewA, v2, cm1)).toBe("no error");
      const cm4 = await addCrew("Synthetic Crew Fourth");
      await deactivate(cm4);
      expect(await tryDecide(w.ownerA, v2, cm4, { on_behalf: true })).toMatch(/^RT409: crew_inactive:/);
    });
  });

  describe("races", () => {
    it("24: two first schedule entries race: one commits, the other is RT409 schedule_moved", async () => {
      const p = await freshProject();
      const results = await Promise.allSettled([1, 2, 3, 4].map(() => add(w.ownerA, "schedule_entry", sched(p))));
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      for (const r of results) if (r.status === "rejected") expect(String((r.reason as Error).message)).toMatch(/schedule_moved/);
      const { rows } = await w.pool.query("select count(*)::int as n from schedule_entry where project_id = $1", [p]);
      expect(rows[0].n).toBe(1);
    });

    it("25: a decision and the next work order version race: an acceptance never lands on a superseded version", async () => {
      const e = await executedAgreement(w);
      const v1 = await add(w.ownerA, "work_order_version", woRow(e, 1, null));
      const cm = await addCrew("Synthetic Crew Race");
      const settled = await Promise.allSettled([
        add(w.ownerA, "work_order_version", woRow(e, 2, v1)),
        add(w.ownerA, "work_order_acceptance", { work_order_version_id: v1, crew_member_id: cm, decision: "accepted", typed_name: "Synthetic Crew Race", on_behalf: true }),
        add(w.ownerA, "work_order_version", woRow(e, 2, v1)),
      ]);
      expect(settled.filter((r) => r.status === "fulfilled" && settled.indexOf(r) !== 1)).toHaveLength(1);
      const { rows } = await w.pool.query<{ ok: boolean }>(
        `select a.created_xact < v2.created_xact as ok from work_order_acceptance a
           join work_order_version v2 on v2.supersedes_id = a.work_order_version_id where a.work_order_version_id = $1`, [v1]);
      for (const r of rows) expect(r.ok).toBe(true);
    });
  });

  describe("append-only and tenancy", () => {
    it("23: updates and deletes are refused 42501 on every new table; company B sees none of A's rows", async () => {
      const p = await freshProject();
      const entry = await add(w.ownerA, "schedule_entry", sched(p));
      const permit = await add(w.ownerA, "permit", { project_id: p, permit_required: "no", no_permit_reason: "Synthetic: repair only" });
      const review = await add(w.ownerA, "site_review", { project_id: p, schedule_entry_id: entry, weather_ok: true, site_ok: true });
      const wov = (await headOf(exec.projectId)).id;
      const acc = (await w.pool.query<{ id: string }>("select id from work_order_acceptance limit 1")).rows[0]?.id ?? randomUUID();
      const ids: Record<string, string> = { schedule_entry: entry, permit, site_review: review, work_order_version: wov, work_order_acceptance: acc };
      for (const [table, id] of Object.entries(ids)) {
        expect(await owner((c) => attemptWithMessage(c, `update ${table} set created_by = created_by where id = $1`, [id])), table).toMatch(/^42501:/);
        expect(await owner((c) => attemptWithMessage(c, `delete from ${table} where id = $1`, [id])), table).toMatch(/^42501:/);
        // even the database owner cannot change or remove a row (the append-only trigger)
        await expect(w.pool.query(`update ${table} set created_by = created_by where id = $1`, [id]), table).rejects.toThrow(/append-only/);
        await expect(w.pool.query(`delete from ${table} where id = $1`, [id]), table).rejects.toThrow(/append-only/);
        const mine = await owner(async (c) => Number((await c.query<{ n: string }>(`select count(*) as n from ${table}`)).rows[0]!.n));
        const theirs = await asMember(w, w.ownerB, async (c) => Number((await c.query<{ n: string }>(`select count(*) as n from ${table}`)).rows[0]!.n));
        expect(mine, table).toBeGreaterThan(0);
        expect(theirs, table).toBe(0);
      }
    });
  });
});
