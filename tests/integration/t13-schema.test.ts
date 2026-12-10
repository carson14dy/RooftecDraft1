import { randomBytes, randomUUID } from "node:crypto";

import { HOLD_UNKNOWN, RULES_PACK } from "@rooftec/domain/server";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { computeAgreementClocks } from "../../server/clocks";
import { withTenant } from "../../server/db";
import {
  agreementOf,
  approvedProject,
  attemptWithMessage,
  backdateExecution,
  erecordsConsent,
  execute,
  localDay,
  oralNotice,
  prepareAgreement,
  queue,
  rawAcceptAndRecord,
  rawClocks,
  rawExecuteMove,
  rawExecutedCopy,
  readyToExecute,
  recordSignature,
  type SeededContact,
  seedContact,
  sendAgreementSms,
  setS49,
  sha256,
  uploadReturn,
} from "./agreement-helpers";
import { createWorld, hasDatabase, type Member, type World } from "./helpers";
import { CASH, ODD_PRICES, addPrices, key, prepared, syntheticFull } from "./quote-helpers";

// The T13 schema refuses what the rules forbid, even in raw SQL (plan section 9): grants and append-only tables, frozen
// bindings of an executed agreement and its documents, the hash CHECKs, the signing page held to simulated, the
// reserved evidence kinds, and the deadline rows' consistency with their own walk, start day, span and transaction;
// every agreement move and a link revoke kept to Owner/Admin; an executed copy only in the executing transaction and one
// for every signer at commit (invariant 9); a link only for a handoff.

const T13_TABLES = ["agreement", "agreement_signer", "agreement_document", "agreement_return_file", "agreement_signature", "deadline_clock", "signed_link", "delivery"];
const APPEND_ONLY = ["agreement_signer", "agreement_document", "agreement_return_file", "deadline_clock"];

async function attempt(c: pg.PoolClient, sql: string, params: unknown[] = []): Promise<string> {
  await c.query("savepoint t13s");
  try {
    await c.query(sql, params);
    return "no error";
  } catch (error) {
    return String((error as { code?: string }).code);
  } finally {
    await c.query("rollback to savepoint t13s");
  }
}

describe.skipIf(!hasDatabase)("T13: the agreement schema in raw SQL", () => {
  let w: World;
  let executed: Awaited<ReturnType<typeof readyToExecute>>;
  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("t13s") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    await setS49(w);
    executed = await readyToExecute(w);
    const ran = await execute(w, executed.agreement, executed.owner);
    expect(ran.status, JSON.stringify(ran.body)).toBe(200);
  });
  afterAll(async () => w?.close());

  const asOwner = <T>(fn: (c: pg.PoolClient) => Promise<T>) => withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, fn);

  it("gives the runtime role select and insert only, updates on the columns a move names, no delete or truncate", async () => {
    const { rows } = await w.pool.query<{ t: string; p: string }>(
      "select table_name as t, string_agg(privilege_type, ',' order by privilege_type) as p from information_schema.role_table_grants where grantee = 'rooftec_app' and table_name = any($1) group by 1 order by 1",
      [T13_TABLES],
    );
    expect(Object.fromEntries(rows.map((r) => [r.t, r.p]))).toEqual(Object.fromEntries(T13_TABLES.sort().map((t) => [t, "INSERT,SELECT"])));
    const { rows: cols } = await w.pool.query<{ t: string; c: string }>(
      "select table_name as t, string_agg(column_name, ',' order by column_name) as c from information_schema.column_privileges where grantee = 'rooftec_app' and privilege_type = 'UPDATE' and table_name = any($1) group by 1 order by 1",
      [T13_TABLES],
    );
    expect(Object.fromEntries(cols.map((r) => [r.t, r.c.split(",")]))).toEqual({
      agreement: [
        "acceptance_evidence_id", "cancellation_file_id", "cancellation_method", "cancellation_note", "cancellation_postmark_unreadable", "cancellation_received_at", "cancellation_sent_at",
        "execution_key", "hold_override_reason", "hold_release_kind", "oral_notice_at", "oral_notice_by", "refund_due_by", "state", "void_reason",
      ],
      agreement_signature: ["ack_returned_file_id", "notice_acknowledged_at"],
      delivery: ["failed_reason", "link_id", "message_sha256", "message_text", "sent_at", "status", "suppressed_reason"],
      signed_link: ["revoke_reason"],
    });
    // Every guard, revision and audit trigger is enabled, and every table refuses TRUNCATE.
    const { rows: triggers } = await w.pool.query<{ t: string; n: string }>(
      "select c.relname as t, string_agg(g.tgname, ',' order by g.tgname) as n from pg_trigger g join pg_class c on c.oid = g.tgrelid where not g.tgisinternal and g.tgenabled = 'O' and c.relname = any($1) group by 1",
      [T13_TABLES],
    );
    for (const t of T13_TABLES) expect(triggers.find((x) => x.t === t)?.n, t).toMatch(/_no_truncate/);
    // T15 (migration 026): an agreement is never written for a change order (enabled, not internal; the query above keeps only enabled triggers).
    expect(triggers.find((x) => x.t === "agreement")?.n, "agreement").toMatch(/\bagreement_not_on_change_order\b/);
  });

  it("the hold guard knows the domain's two unknown-release texts word for word", async () => {
    const { rows } = await w.pool.query<{ def: string }>("select pg_get_functiondef('deadline_clock_guard'::regproc) as def");
    expect(rows[0]!.def).toContain(`'${HOLD_UNKNOWN.window}'`);
    expect(rows[0]!.def).toContain(`'${HOLD_UNKNOWN.mailGrace}'`);
  });

  it("refuses update and delete on the append-only tables, and every frozen change to an executed agreement, as rooftec_app", async () => {
    const id = executed.agreement.id;
    const out = await asOwner(async (c) => {
      const o: Record<string, string> = {};
      for (const t of APPEND_ONLY) {
        o[`${t}:update`] = await attempt(c, `update ${t} set company_id = company_id where agreement_id = $1`, [id]);
        o[`${t}:delete`] = await attempt(c, `delete from ${t} where agreement_id = $1`, [id]);
      }
      o.contract = await attempt(c, "update agreement set state = state, contract_sha256 = $2 where id = $1", [id, "0".repeat(64)]);
      o.executedAt = await attempt(c, "update agreement set state = 'cancelled' where id = $1", [id]);
      o.backToApproved = await attempt(c, "update agreement set state = 'approved' where id = $1", [id]);
      o.deleteAgreement = await attempt(c, "delete from agreement where id = $1", [id]);
      o.signatureEdit = await attempt(c, "update agreement_signature set notice_acknowledged_at = now() where agreement_id = $1", [id]);
      o.version = await attempt(c, "update estimate_version set state = 'voided', state_reason = 'x' where id = $1", [executed.versionId]);
      return o;
    });
    for (const t of APPEND_ONLY) {
      expect(out[`${t}:update`], t).toBe("42501");
      expect(out[`${t}:delete`], t).toBe("42501");
    }
    expect(out).toMatchObject({ contract: "42501", deleteAgreement: "42501", version: "42501" });
    // A cancellation without its stated times is refused by the database's CHECK or guard; executed never returns to approved.
    expect(["23514", "42501", "23502"]).toContain(out.executedAt);
    expect(out.backToApproved).toBe("RT409");
    expect(out.signatureEdit).toBe("RT409");
  });

  it("a hash CHECK catches an edited byte even with the triggers off (test database only)", async () => {
    const c = await w.pool.connect();
    try {
      await c.query("begin");
      await c.query("set local session_replication_role = replica");
      const edited = await attempt(c, "update agreement_document set pdf = overlay(pdf placing '\\x58'::bytea from 20 for 1) where agreement_id = $1 and kind = 'contract'", [executed.agreement.id]);
      const json = await attempt(c, "update agreement_document set document_json = document_json || ' ' where agreement_id = $1 and kind = 'notice'", [executed.agreement.id]);
      const ret = await attempt(c, "update agreement_return_file set bytes = bytes || '\\x00'::bytea where agreement_id = $1", [executed.agreement.id]);
      // The signing page stays simulated: a manual signing-page row is refused by the CHECK itself.
      const manualPage = await attempt(
        c,
        `insert into agreement_signature (company_id, agreement_id, version_id, project_contact_id, contract_sha256, notice_sha256, method, capability_mode,
           signed_at_stated, typed_name, link_id, recorded_by, idempotency_key, request_sha256, created_xact)
         select company_id, agreement_id, version_id, project_contact_id, contract_sha256, notice_sha256, 'signing_page', 'manual', now(), 'Pat', null, $2, $3, request_sha256, 0
           from agreement_signature where agreement_id = $1 limit 1`,
        [executed.agreement.id, w.ownerA.userId, `forged-${randomUUID()}`],
      );
      await c.query("rollback");
      expect({ edited, json, ret, manualPage }).toEqual({ edited: "23514", json: "23514", ret: "23514", manualPage: "23514" });
    } finally {
      c.release();
    }
  });

  it("reserves quote_acceptance and e_records_consent: the evidence route refuses them to every role; SQL names the acting Owner/Admin", async () => {
    for (const m of [w.ownerA, w.estimatorA, w.crewA]) {
      for (const kind of ["quote_acceptance", "e_records_consent"]) {
        expect((await w.request(m, "POST", "/api/evidence", { kind, capabilityMode: "manual" })).status, `${kind} ${m.email}`).toBe(403);
      }
    }
    const photo = await w.request(w.crewA, "POST", "/api/evidence", { kind: "photo", capabilityMode: "manual" });
    expect(photo.status).toBe(201);
    expect((await w.pool.query("select captured_by from evidence where id = $1", [photo.body.id])).rows[0].captured_by).toBe(w.crewA.userId);
    const out = await asOwner(async (c) => {
      const reserved = await c.query<{ captured_by: string }>(
        "insert into evidence (company_id, kind, capability_mode, captured_by, subject_table, subject_id, detail) values (app_company_id(), 'quote_acceptance', 'manual', $1, 'estimate_version', $2, '{}') returning captured_by",
        [w.crewA.userId, executed.versionId],
      );
      const plain = await c.query<{ captured_by: string }>(
        "insert into evidence (company_id, kind, capability_mode, captured_by) values (app_company_id(), 'photo', 'live', $1) returning captured_by",
        [w.crewA.userId],
      );
      return { reserved: reserved.rows[0]!.captured_by, plain: plain.rows[0]!.captured_by, noSubject: await attempt(c, "insert into evidence (company_id, kind, capability_mode) values (app_company_id(), 'e_records_consent', 'manual')") };
    });
    expect(out).toEqual({ reserved: w.ownerA.userId, plain: w.crewA.userId, noSubject: "42501" });
    const crew = await withTenant(w.requests, { companyId: w.companyA, userId: w.crewA.userId }, (c) =>
      attempt(c, "insert into evidence (company_id, kind, capability_mode, subject_table, subject_id) values (app_company_id(), 'quote_acceptance', 'manual', 'estimate_version', $1)", [executed.versionId]),
    );
    expect(crew).toBe("42501");
  });

  it("refuses every agreement move and a link revoke to an Estimator and to Crew in raw SQL, where Owner/Admin's same statement goes through", async () => {
    // An approved agreement (no oral notice yet), one ready to execute, and one executed with both windows ended.
    const fresh = await approvedProject(w, false);
    const approvedAgreement = await prepareAgreement(w, fresh.versionId, [{ projectContactId: fresh.owner.projectContactId }]);
    const ready = await readyToExecute(w);
    const ended = await readyToExecute(w);
    const ran = await execute(w, ended.agreement, ended.owner);
    expect(ran.status, JSON.stringify(ran.body)).toBe(200);
    await backdateExecution(w, ended.agreement.id, 30);
    const linkId = (await w.pool.query<{ id: string }>("select link_id as id from delivery where agreement_id = $1 and link_id is not null", [ready.agreement.id])).rows[0]!.id;
    const moves = (m: Member) =>
      withTenant(w.requests, { companyId: w.companyA, userId: m.userId }, async (c) => ({
        oralNotice: await attemptWithMessage(c, "update agreement set oral_notice_at = now() - interval '1 minute', oral_notice_by = $2 where id = $1", [approvedAgreement.id, w.ownerA.userId]),
        void: await attemptWithMessage(c, "update agreement set state = 'voided', void_reason = 'Synthetic: raw void' where id = $1", [approvedAgreement.id]),
        execute: await attemptWithMessage(c, "update agreement set state = 'executed', execution_key = $2, acceptance_evidence_id = gen_random_uuid() where id = $1", [ready.agreement.id, key("raw")]),
        holdRelease: await attemptWithMessage(c, "update agreement set hold_release_kind = 'owner_override', hold_override_reason = 'Synthetic: raw release' where id = $1", [ended.agreement.id]),
        cancel: await attemptWithMessage(
          c,
          "update agreement set state = 'cancelled', cancellation_sent_at = now() - interval '2 hours', cancellation_received_at = now() - interval '1 hour', cancellation_method = 'mail' where id = $1",
          [ended.agreement.id],
        ),
        revoke: await attemptWithMessage(c, "update signed_link set revoke_reason = 'Synthetic: raw revoke' where id = $1", [linkId]),
      }));
    for (const m of [w.estimatorA, w.crewA]) {
      expect(await moves(m), m.email).toEqual({
        oralNotice: "42501: only an active Owner/Admin records an agreement's oral notice",
        void: "42501: only an active Owner/Admin records an agreement's void",
        execute: "42501: only an active Owner/Admin records an agreement's execute",
        holdRelease: "42501: only an active Owner/Admin records an agreement's hold release",
        cancel: "42501: only an active Owner/Admin records an agreement's cancel",
        revoke: "42501: only an active Owner/Admin revokes a link",
      });
    }
    // The control: as Owner/Admin each statement passes the role check (each rolled back). The raw execute then stops at
    // the version's acceptance, a later check than the role and the signatures.
    const owner = await moves(w.ownerA);
    expect(owner).toMatchObject({ oralNotice: "no error", void: "no error", holdRelease: "no error", cancel: "no error", revoke: "no error" });
    expect(owner.execute).toMatch(/^42501: execution names its version's acceptance evidence/);
    // Nothing stayed.
    expect((await w.pool.query("select state, oral_notice_at from agreement where id = $1", [approvedAgreement.id])).rows[0]).toEqual({ state: "approved", oral_notice_at: null });
    expect((await w.pool.query("select state, hold_released_at from agreement where id = $1", [ended.agreement.id])).rows[0]).toEqual({ state: "executed", hold_released_at: null });
    expect((await w.pool.query("select revoked_at from signed_link where id = $1", [linkId])).rows[0].revoked_at).toBeNull();
  });

  it("refuses an executed copy queued after the executing transaction, even from Owner/Admin (invariant 9)", async () => {
    const out = await asOwner((c) =>
      attemptWithMessage(c, () =>
        rawExecutedCopy(c, { projectId: executed.projectId, versionId: executed.versionId, agreementId: executed.agreement.id, projectContactId: executed.owner.projectContactId }),
      ),
    );
    expect(out).toBe("42501: an executed copy is queued in the transaction that executes its agreement, or again once that signer's copy is suppressed or failed (invariant 9)");
    // And before execution: an approved agreement gets no executed copy.
    const r = await readyToExecute(w);
    const early = await asOwner((c) =>
      attemptWithMessage(c, () => rawExecutedCopy(c, { projectId: r.projectId, versionId: r.versionId, agreementId: r.agreement.id, projectContactId: r.owner.projectContactId })),
    );
    expect(early).toMatch(/^42501: /);
    expect((await w.pool.query("select count(*)::int as n from delivery where agreement_id = $1 and purpose = 'executed_copy'", [executed.agreement.id])).rows[0].n).toBe(1);
  });

  it("refuses deadline rows a day early, an hour off, on another start day, before the windows, or outside the executing transaction", async () => {
    // Outside the executing transaction: the executed agreement's clocks are written; another is refused.
    const outside = await asOwner((c) =>
      attempt(
        c,
        `insert into deadline_clock (company_id, agreement_id, kind, trigger, starts_at, start_local_day, due_at, due_local_day, unknown_reason, rule, rules_pack_version, rules_pack_sha256)
         select company_id, agreement_id, 'refund', 'cancellation_received', starts_at, start_local_day, null, due_local_day, null, rule, rules_pack_version, rules_pack_sha256
           from deadline_clock where agreement_id = $1 and kind = 'ftc'`,
        [executed.agreement.id],
      ),
    );
    expect(outside).toBe("42501");

    // Inside an execution done by hand in SQL (then rolled back): only the consistent rows go in.
    const r = await readyToExecute(w);
    // The transaction is rolled back at the end (a thrown result), so the commit-time check never runs on it.
    class Done {
      constructor(readonly value: Record<string, string>) {}
    }
    const out = await asOwner(async (c) => {
      const v = (await c.query<{ document_sha256: string; revision: number }>("select document_sha256, revision from estimate_version where id = $1", [r.versionId])).rows[0]!;
      const ev = await c.query<{ id: string }>(
        "insert into evidence (company_id, kind, capability_mode, subject_table, subject_id, detail) values (app_company_id(), 'quote_acceptance', 'manual', 'estimate_version', $1, $2) returning id",
        [r.versionId, JSON.stringify({ documentSha256: v.document_sha256 })],
      );
      await c.query("update estimate_version set state = 'accepted', accepted_evidence_id = $1, acceptance_key = $2 where id = $3", [ev.rows[0]!.id, `agreement:${r.agreement.id}`, r.versionId]);
      const pdf = Buffer.from("%PDF-1.4\n% synthetic execution record\n%%EOF\n", "latin1");
      await c.query(
        `insert into agreement_document (company_id, agreement_id, kind, schema, document_json, document_json_sha256, pdf, byte_size, sha256)
         values (app_company_id(), $1, 'execution_record', 'rooftec.execution-record/1', '{}', encode(sha256(convert_to('{}', 'UTF8')), 'hex'), $2::bytea, octet_length($2::bytea), encode(sha256($2::bytea), 'hex'))`,
        [r.agreement.id, pdf],
      );
      await c.query("update agreement set state = 'executed', execution_key = $1, acceptance_evidence_id = $2 where id = $3", [`raw-${randomUUID()}`, ev.rows[0]!.id, r.agreement.id]);
      const at = (await c.query<{ iso: string }>(`select to_char(executed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as iso from agreement where id = $1`, [r.agreement.id])).rows[0]!.iso;
      const clocks = await computeAgreementClocks(c, { executedAt: at, timeZone: "America/Chicago", pack: RULES_PACK });
      const pack = (await c.query<{ v: string; s: string }>("select rules_pack_version as v, rules_pack_sha256 as s from agreement where id = $1", [r.agreement.id])).rows[0]!;
      const insert = (row: (typeof clocks.rows)[number], over: Partial<Record<"startLocalDay" | "dueAt" | "dueLocalDay" | "unknownReason", string | null>> = {}) =>
        attempt(
          c,
          `insert into deadline_clock (company_id, agreement_id, kind, trigger, starts_at, start_local_day, due_at, due_local_day, unknown_reason, rule, rules_pack_version, rules_pack_sha256)
           values (app_company_id(), $1, $2, $3, $4::timestamptz, $5::date, $6::timestamptz, $7::date, $8, $9, $10, $11)`,
          [r.agreement.id, row.kind, row.trigger, row.startsAt, over.startLocalDay ?? row.startLocalDay, "dueAt" in over ? over.dueAt : row.dueAt,
            "dueLocalDay" in over ? over.dueLocalDay : row.dueLocalDay, "unknownReason" in over ? over.unknownReason : row.unknownReason, JSON.stringify(row.rule), pack.v, pack.s],
        );
      const keep = (row: (typeof clocks.rows)[number]) =>
        c.query(
          `insert into deadline_clock (company_id, agreement_id, kind, trigger, starts_at, start_local_day, due_at, due_local_day, unknown_reason, rule, rules_pack_version, rules_pack_sha256)
           values (app_company_id(), $1, $2, $3, $4::timestamptz, $5::date, $6::timestamptz, $7::date, $8, $9, $10, $11)`,
          [r.agreement.id, row.kind, row.trigger, row.startsAt, row.startLocalDay, row.dueAt, row.dueLocalDay, row.unknownReason, JSON.stringify(row.rule), pack.v, pack.s],
        );
      const [sd, ftc, hold] = clocks.rows as [(typeof clocks.rows)[number], (typeof clocks.rows)[number], (typeof clocks.rows)[number]];
      const dayBefore = (d: string) => new Date(Date.parse(`${d}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
      const plusHour = (iso: string) => new Date(Date.parse(iso) + 3_600_000).toISOString();
      const o: Record<string, string> = {
        sdHourOff: await insert(sd, { dueAt: plusHour(sd.dueAt!) }),
        sdStartDay: await insert(sd, { startLocalDay: dayBefore(sd.startLocalDay) }),
        holdFirst: await insert(hold),
      };
      await keep(sd);
      o.ftcDayEarly = await insert(ftc, { dueLocalDay: dayBefore(ftc.dueLocalDay!) });
      o.ftcDayEarlyMidnight = (await c.query<{ t: string }>("select local_midnight_after($1::date, 'America/Chicago')::text as t", [dayBefore(ftc.dueLocalDay!)])).rows[0]!.t;
      o.ftcDayEarlyBoth = await insert(ftc, { dueLocalDay: dayBefore(ftc.dueLocalDay!), dueAt: new Date(Date.parse(ftc.dueAt!) - 86_400_000).toISOString() });
      o.ftcHourOff = await insert(ftc, { dueAt: plusHour(ftc.dueAt!) });
      o.ftcUtcDay = await insert(ftc, { startLocalDay: dayBefore(ftc.startLocalDay) });
      // A walk consistent with itself but too short for the FTC window: one business day (Sundays skipped as Sundays).
      // The guard's span backstop (3 to 10 days after the start day) refuses it; the walk itself stays the domain's.
      const nextDay = (d: string) => new Date(Date.parse(`${d}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
      const shortDays: Array<{ day: string; kind: string; n: number | null }> = [];
      let last = ftc.startLocalDay;
      while (!shortDays.some((d) => d.kind === "business")) {
        last = nextDay(last);
        shortDays.push(new Date(`${last}T12:00:00Z`).getUTCDay() === 0 ? { day: last, kind: "sunday", n: null } : { day: last, kind: "business", n: 1 });
      }
      const lastMidnight = (await c.query<{ t: string }>(`select to_char(local_midnight_after($1::date, 'America/Chicago') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as t`, [last])).rows[0]!.t;
      o.ftcOneBusinessDay = await insert({ ...ftc, rule: { ...ftc.rule, businessDays: "1", days: shortDays } }, { dueLocalDay: last, dueAt: lastMidnight });
      o.ftcOneBusinessDayWalk = await attempt(c, "select deadline_walk_check($1, $2::date, $3::date)", [JSON.stringify({ businessDays: "1", days: shortDays }), ftc.startLocalDay, last]);
      await keep(ftc);
      o.holdBeforeWindows = await insert(hold, { dueAt: sd.dueAt, unknownReason: null });
      o.holdWrongReason = await insert(hold, { unknownReason: "unknown" });
      o.holdOk = await insert(hold);
      throw new Done(o);
    }).catch((e: unknown) => {
      if (e instanceof Done) return e.value;
      throw e;
    });
    expect(out).toMatchObject({
      sdHourOff: "23514",
      sdStartDay: "23514",
      holdFirst: "42501",
      ftcDayEarly: "23514",
      ftcDayEarlyBoth: "23514",
      ftcHourOff: "23514",
      ftcUtcDay: "23514",
      ftcOneBusinessDay: "23514",
      ftcOneBusinessDayWalk: "no error", // consistent with itself: the guard checks the row's own walk and the span bound, never the holiday table (review F3)
      holdBeforeWindows: "23514",
      holdWrongReason: "23514",
      holdOk: "no error",
    });
    // Rolled back: nothing of the hand execution stayed.
    expect((await w.pool.query("select state from agreement where id = $1", [r.agreement.id])).rows[0].state).toBe("approved");
  });
});

describe.skipIf(!hasDatabase)("T13: an execution is whole at commit", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("t13s2") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    await setS49(w);
  });
  afterAll(async () => w?.close());

  /** One transaction as Owner/Admin: "committed", or the database's code and message (at a statement or at commit). */
  const run = (fn: (c: pg.PoolClient) => Promise<unknown>) =>
    withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, fn).then(() => "committed", (e: { code?: string; message?: string }) => `${e.code}: ${e.message}`);

  it("refuses at commit an execution without its clocks and executed copies, and an execution record without an execution", async () => {
    const r = await readyToExecute(w);
    const record = (c: pg.PoolClient) =>
      c.query(
        `insert into agreement_document (company_id, agreement_id, kind, schema, document_json, document_json_sha256, pdf, byte_size, sha256)
         values (app_company_id(), $1, 'execution_record', 'rooftec.execution-record/1', '{}', encode(sha256(convert_to('{}', 'UTF8')), 'hex'), $2::bytea, octet_length($2::bytea), encode(sha256($2::bytea), 'hex'))`,
        [r.agreement.id, Buffer.from("%PDF-1.4\n% synthetic\n%%EOF\n", "latin1")],
      );
    expect(await run(record)).toMatch(/^42501: an execution record is stored only in the transaction that executes its agreement/);
    const executeBare = async (c: pg.PoolClient) => {
      const v = (await c.query<{ document_sha256: string }>("select document_sha256 from estimate_version where id = $1", [r.versionId])).rows[0]!;
      const ev = await c.query<{ id: string }>(
        "insert into evidence (company_id, kind, capability_mode, subject_table, subject_id, detail) values (app_company_id(), 'quote_acceptance', 'manual', 'estimate_version', $1, $2) returning id",
        [r.versionId, JSON.stringify({ documentSha256: v.document_sha256 })],
      );
      await c.query("update estimate_version set state = 'accepted', accepted_evidence_id = $1, acceptance_key = $2 where id = $3", [ev.rows[0]!.id, `agreement:${r.agreement.id}`, r.versionId]);
      await record(c);
      await c.query("update agreement set state = 'executed', execution_key = $1, acceptance_evidence_id = $2 where id = $3", [`raw-${randomUUID()}`, ev.rows[0]!.id, r.agreement.id]);
    };
    expect(await run(executeBare)).toMatch(/^42501: execution writes the SD, FTC and hold clocks in the executing transaction/);
    expect((await w.pool.query("select a.state, v.state as version from agreement a join estimate_version v on v.id = a.version_id where a.id = $1", [r.agreement.id])).rows[0]).toEqual({
      state: "approved",
      version: "issued", // the agreement's confirmed SMS issued it; the refused execution accepted nothing
    });
  });

  it("refuses at commit an execution that queues the executed copy for one signer of two (invariant 9); with both copies it commits", async () => {
    const r = await readyTwoSigners(w);
    const execution = (copiesFor: SeededContact[]) => async (c: pg.PoolClient) => {
      const evidenceId = await rawAcceptAndRecord(c, { versionId: r.versionId, agreementId: r.agreement.id });
      await rawExecuteMove(c, r.agreement.id, evidenceId);
      await rawClocks(c, r.agreement.id, RULES_PACK);
      for (const s of copiesFor) await rawExecutedCopy(c, { projectId: r.projectId, versionId: r.versionId, agreementId: r.agreement.id, projectContactId: s.projectContactId });
    };
    const state = async () =>
      (
        await w.pool.query(
          `select a.state, v.state as version, (select count(*)::int from delivery d where d.agreement_id = a.id and d.purpose = 'executed_copy') as copies,
                  (select count(*)::int from deadline_clock k where k.agreement_id = a.id) as clocks
             from agreement a join estimate_version v on v.id = a.version_id where a.id = $1`,
          [r.agreement.id],
        )
      ).rows[0];
    expect(await run(execution([r.owner]))).toBe("42501: execution queues the executed copy for every signer in the executing transaction (invariant 9)");
    expect(await state()).toEqual({ state: "approved", version: "issued", copies: 0, clocks: 0 });
    // The same execution with a copy for each signer is whole: it commits.
    expect(await run(execution([r.owner, r.second]))).toBe("committed");
    expect(await state()).toEqual({ state: "executed", version: "accepted", copies: 2, clocks: 3 });
    const { rows } = await w.pool.query("select count(*)::int as n from delivery d join agreement a on a.id = d.agreement_id where a.id = $1 and d.purpose = 'executed_copy' and d.created_xact = a.executed_xact", [r.agreement.id]);
    expect(rows[0].n).toBe(2);
  });

  it("refuses at commit a link made for no handoff, even from Owner/Admin", async () => {
    const p = await approvedProject(w, false);
    const madeAlone = async (c: pg.PoolClient) => {
      const v = (await c.query<{ document_sha256: string }>("select document_sha256 from estimate_version where id = $1", [p.versionId])).rows[0]!;
      await c.query(
        `insert into signed_link (company_id, project_id, version_id, project_contact_id, purpose, files, token_sha256, expires_at)
         values (app_company_id(), $1, $2, $3, 'documents', $4, $5, now() + interval '1 day')`,
        [p.projectId, p.versionId, p.owner.projectContactId, JSON.stringify([{ kind: "quote", sha256: v.document_sha256 }]), sha256(randomBytes(32))],
      );
    };
    expect(await run(madeAlone)).toBe("42501: a link is made only for a delivery's handoff");
    expect((await w.pool.query("select count(*)::int as n from signed_link where project_id = $1", [p.projectId])).rows[0].n).toBe(0);
  });
});

describe.skipIf(!hasDatabase)("T13: the database's own backstops, reached in raw SQL past each route's check", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("t13s3") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    await setS49(w);
  });
  afterAll(async () => w?.close());

  const asOwner = <T>(fn: (c: pg.PoolClient) => Promise<T>) => withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, fn);
  const override = (id: string) => `update agreement set hold_release_kind = 'owner_override', hold_override_reason = 'Synthetic: raw release' where id = '${id}'`;

  /** A signed return recorded in raw SQL as Owner/Admin, its stated time an SQL expression (the file uploaded first). */
  const rawSignature = (c: pg.PoolClient, a: { id: string; versionId: string; contact: SeededContact; fileId: string; hashes: { contract: string; notice: string } }, signedAt = "now()") =>
    attemptWithMessage(
      c,
      `insert into agreement_signature (company_id, agreement_id, version_id, project_contact_id, contract_sha256, notice_sha256, method, capability_mode,
         returned_file_id, signed_at_stated, notice_acknowledged_at, recorded_by, idempotency_key, request_sha256, created_xact)
       values (app_company_id(), $1, $2, $3, $4, $5, 'pdf_returned', 'manual', $6, ${signedAt}, now(), app_user_id(), $7, $8, 0)`,
      [a.id, a.versionId, a.contact.projectContactId, a.hashes.contract, a.hashes.notice, a.fileId, key("raw-signature"), sha256(randomBytes(16))],
    );

  /** An approved project with an agreement to its owner and a returned signature file uploaded, nothing delivered. */
  async function agreementWithFile() {
    const p = await approvedProject(w, false);
    const agreement = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
    const up = await uploadReturn(w, agreement.id);
    expect([200, 201], JSON.stringify(up.body)).toContain(up.status);
    return { ...p, agreement, file: up.body.file.id as string };
  }

  /** Executed through the API, with or without the oral notice before execution and the notice acknowledgment; then 30 days back. */
  async function executedWithout(missing: "oral_notice" | "acknowledgment") {
    const p = await approvedProject(w, false);
    const agreement = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
    await erecordsConsent(w, p.owner, p.projectId, "sms");
    await sendAgreementSms(w, { versionId: p.versionId, agreementId: agreement.id, contact: p.owner, linkExpiresOn: await localDay(w, 7) });
    const sig = await recordSignature(w, agreement, p.owner, missing === "acknowledgment" ? { noticeAcknowledgedAt: null } : {});
    expect(sig.status, JSON.stringify(sig.body)).toBe(201);
    const ready = missing === "oral_notice" ? sig.body.agreement : await oralNotice(w, agreement.id, sig.body.agreement.revision);
    const ran = await execute(w, ready, p.owner);
    expect(ran.status, JSON.stringify(ran.body)).toBe(200);
    await backdateExecution(w, agreement.id, 30);
    return { ...p, agreement: ran.body.agreement };
  }

  it("S24: the hold release needs the oral notice at or before execution, whatever the route checked", async () => {
    const r = await executedWithout("oral_notice");
    // Both windows ended 30 days ago; the override is refused for the missing notice alone.
    const missing = "RT409: oral_notice_missing: the oral notice of the right to cancel was not recorded at or before execution (S24)";
    expect(await asOwner((c) => attemptWithMessage(c, override(r.agreement.id)))).toBe(missing);
    expect(await asOwner((c) => attemptWithMessage(c, override(r.agreement.id).replace("'owner_override', hold_override_reason = 'Synthetic: raw release'", "'computed_time'")))).toBe(missing);
    // The notice recorded now, after the execution, still does not count.
    const page = await agreementOf(w, r.projectId);
    await oralNotice(w, r.agreement.id, page.agreement.revision);
    expect(await asOwner((c) => attemptWithMessage(c, override(r.agreement.id)))).toBe(missing);
    expect((await w.pool.query("select hold_released_at from agreement where id = $1", [r.agreement.id])).rows[0].hold_released_at).toBeNull();
  });

  it("S24: the hold release needs every counting signature's acknowledgment; with it recorded, the same override passes", async () => {
    const r = await executedWithout("acknowledgment");
    expect(await asOwner((c) => attemptWithMessage(c, override(r.agreement.id)))).toBe(
      "RT409: acknowledgment_missing: a signer's acknowledgment of the notice is not recorded (S24)",
    );
    // The control, rolled back: the acknowledgment recorded in raw SQL, then the same override goes through.
    const control = await asOwner((c) =>
      attemptWithMessage(c, async () => {
        await c.query("update agreement_signature set notice_acknowledged_at = now() - interval '1 minute' where agreement_id = $1", [r.agreement.id]);
        await c.query(override(r.agreement.id));
      }),
    );
    expect(control).toBe("no error");
    expect((await w.pool.query("select hold_released_at from agreement where id = $1", [r.agreement.id])).rows[0].hold_released_at).toBeNull();
  });

  it("invariant 10: a signature counts only after a manual delivery to that signer confirmed sent before the stated signing time", async () => {
    const r = await agreementWithFile();
    const sig = (c: pg.PoolClient, signedAt?: string) => rawSignature(c, { id: r.agreement.id, versionId: r.versionId, contact: r.owner, fileId: r.file, hashes: r.agreement.hashes }, signedAt);
    const notDelivered = "RT409: not_delivered: the agreement was not delivered to this signer (confirmed as sent) before the stated signing time";
    const out: Record<string, string> = {};
    out.nothing = await asOwner((c) => sig(c));
    // A simulated SMS is "sent" at its handoff, labelled, and satisfies no gate.
    await erecordsConsent(w, r.owner, r.projectId, "sms");
    const [simulated] = await queue(w, {
      purpose: "agreement",
      versionId: r.versionId,
      agreementId: r.agreement.id,
      mode: "simulated",
      recipients: [{ projectContactId: r.owner.projectContactId, channel: "sms_carson_phone", contactPointId: r.owner.phonePointId }],
    });
    expect((await w.request(w.ownerA, "POST", `/api/deliveries/${simulated!.id}/handoff`, {})).body.status).toBe("sent");
    out.simulated = await asOwner((c) => sig(c));
    // A manual SMS handed to Carson's phone but not yet confirmed sent.
    const [manual] = await queue(w, {
      purpose: "agreement",
      versionId: r.versionId,
      agreementId: r.agreement.id,
      recipients: [{ projectContactId: r.owner.projectContactId, channel: "sms_carson_phone", contactPointId: r.owner.phonePointId }],
      linkExpiresOn: await localDay(w, 7),
    });
    const h = await w.request(w.ownerA, "POST", `/api/deliveries/${manual!.id}/handoff`, {});
    expect(h.body.status).toBe("handed");
    out.handed = await asOwner((c) => sig(c));
    // Confirmed sent: a stated signing time before the send still does not count; at or after it, it does (rolled back).
    const o = await w.request(w.ownerA, "POST", `/api/deliveries/${manual!.id}/outcome`, { outcome: "sent", sentAt: new Date().toISOString(), revision: h.body.delivery.revision });
    expect(o.status, JSON.stringify(o.body)).toBe(200);
    const sentAt = `(select sent_at from delivery where id = '${manual!.id}')`;
    out.signedBeforeSend = await asOwner((c) => sig(c, `${sentAt} - interval '1 millisecond'`));
    out.signedAfterSend = await asOwner((c) => sig(c, sentAt));
    expect(out).toEqual({ nothing: notDelivered, simulated: notDelivered, handed: notDelivered, signedBeforeSend: notDelivered, signedAfterSend: "no error" });
    expect((await w.pool.query("select count(*)::int as n from agreement_signature where agreement_id = $1", [r.agreement.id])).rows[0].n).toBe(0);
  });

  it("invariant 10: a version is issued only by a manual delivery confirmed sent in the issuing transaction", async () => {
    const p = await approvedProject(w, false);
    const inPerson = async (mode: "manual" | "simulated" = "manual") =>
      (await queue(w, { purpose: "quote", versionId: p.versionId, mode, recipients: [{ projectContactId: p.owner.projectContactId, channel: "in_person" }] }))[0]!.id as string;
    const issue = (c: pg.PoolClient, deliveryId: string) => c.query("update estimate_version set state = 'issued', issued_delivery_id = $1 where id = $2", [deliveryId, p.versionId]);
    const refused = "42501: a version is issued by a manual delivery of its quote or agreement, confirmed as sent in this transaction";
    const out: Record<string, string> = {};
    // Queued, not sent.
    const queued = await inPerson();
    out.queued = await asOwner((c) => attemptWithMessage(c, () => issue(c, queued)));
    // Simulated, sent at its handoff (which issues nothing).
    const simulated = await inPerson("simulated");
    expect((await w.request(w.ownerA, "POST", `/api/deliveries/${simulated}/handoff`, {})).body.status).toBe("sent");
    out.simulated = await asOwner((c) => attemptWithMessage(c, () => issue(c, simulated)));
    // Simulated, moved to sent in the issuing transaction itself.
    const simulatedHere = await inPerson("simulated");
    out.simulatedSentHere = await asOwner((c) =>
      attemptWithMessage(c, async () => {
        await c.query("update delivery set status = 'sent' where id = $1", [simulatedHere]);
        await issue(c, simulatedHere);
      }),
    );
    // Sent in person in an earlier transaction (raw, so nothing was issued then).
    const earlier = await inPerson();
    await asOwner((c) => c.query("update delivery set status = 'sent' where id = $1", [earlier]));
    out.earlierTransaction = await asOwner((c) => attemptWithMessage(c, () => issue(c, earlier)));
    // The control, rolled back: the same in-person delivery sent and the version issued in one transaction.
    out.sameTransaction = await asOwner((c) =>
      attemptWithMessage(c, async () => {
        await c.query("update delivery set status = 'sent' where id = $1", [queued]);
        await issue(c, queued);
      }),
    );
    expect(out).toEqual({ queued: refused, simulated: refused, simulatedSentHere: refused, earlierTransaction: refused, sameTransaction: "no error" });
    expect((await w.pool.query("select state from estimate_version where id = $1", [p.versionId])).rows[0].state).toBe("approved");
  });

  it("late_signature: no signature once the agreement is voided or executed, or its version superseded", async () => {
    const late = "RT409: late_signature: the agreement is no longer open for signatures (voided, executed, cancelled, or its version closed or superseded)";
    // Each agreement was delivered in person first, so only the late signature stops the insert.
    const delivered = async () => {
      const r = await agreementWithFile();
      const [d] = await queue(w, { purpose: "agreement", versionId: r.versionId, agreementId: r.agreement.id, recipients: [{ projectContactId: r.owner.projectContactId, channel: "in_person" }] });
      expect((await w.request(w.ownerA, "POST", `/api/deliveries/${d!.id}/handoff`, {})).body.status).toBe("sent");
      return { ...r, sig: (c: pg.PoolClient) => rawSignature(c, { id: r.agreement.id, versionId: r.versionId, contact: r.owner, fileId: r.file, hashes: r.agreement.hashes }) };
    };
    const voided = await delivered();
    const control = await asOwner((c) => voided.sig(c));
    expect(control).toBe("no error"); // rolled back
    const page = await agreementOf(w, voided.projectId);
    expect((await w.request(w.ownerA, "POST", `/api/agreements/${voided.agreement.id}/void`, { reason: "Synthetic: wrong signer", revision: page.agreement.revision })).status).toBe(200);
    const superseded = await delivered();
    await prepared(w, w.ownerA, superseded.projectId, { pricing: CASH });
    // Executed: the signer's own signature file again, after the execution.
    const r = await readyToExecute(w);
    expect((await execute(w, r.agreement, r.owner)).status).toBe(200);
    const fileId = (await w.pool.query<{ f: string }>("select returned_file_id as f from agreement_signature where agreement_id = $1", [r.agreement.id])).rows[0]!.f;
    const out = {
      voided: await asOwner((c) => voided.sig(c)),
      superseded: await asOwner((c) => superseded.sig(c)),
      executed: await asOwner((c) => rawSignature(c, { id: r.agreement.id, versionId: r.versionId, contact: r.owner, fileId, hashes: r.agreement.hashes })),
    };
    expect(out).toEqual({ voided: late, superseded: late, executed: late });
  });

  it("an agreement insert needs the company's time zone to be the pack's (time_zone_mismatch) and the S49 legal name and address (required_fields)", async () => {
    const p = await approvedProject(w, false);
    const a = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
    const row = (await w.pool.query<{ j: Record<string, unknown> }>("select to_jsonb(a) as j from agreement a where id = $1", [a.id])).rows[0]!.j;
    // The same agreement again, after the first is voided (rolled back each time): only the named difference is refused.
    const again = (over: Record<string, unknown>, before?: (c: pg.PoolClient) => Promise<unknown>) =>
      asOwner((c) =>
        attemptWithMessage(c, async () => {
          await c.query("update agreement set state = 'voided', void_reason = 'Synthetic: prepared again' where id = $1", [a.id]);
          if (before) await before(c);
          await c.query("insert into agreement select * from jsonb_populate_record(null::agreement, $1::jsonb)", [
            JSON.stringify({ ...row, id: randomUUID(), idempotency_key: key("raw-agreement"), ...over }),
          ]);
        }),
      );
    expect(await again({})).toBe("no error");
    expect(await again({ time_zone: "America/Denver" })).toBe("RT409: time_zone_mismatch: the company time zone (America/Chicago) is not the rules pack's (America/Denver) (CLK-1)");
    expect(await again({}, (c) => c.query("update company set legal_address = null where id = app_company_id()"))).toBe(
      "RT409: required_fields: the company's legal name and address are not set (S49); the notice must give them",
    );
    expect((await w.pool.query("select count(*)::int as n from agreement where version_id = $1", [p.versionId])).rows[0].n).toBe(1);
  });

  it("after a role reset inside a request transaction, every T13 table and function is refused (42501)", async () => {
    const r = await readyToExecute(w);
    expect((await execute(w, r.agreement, r.owner)).status).toBe(200);
    const out = await asOwner(async (c) => {
      await c.query("reset role");
      const o: Record<string, string> = { who: (await c.query<{ u: string }>("select current_user::text as u")).rows[0]!.u };
      for (const t of T13_TABLES) {
        o[`${t}:select`] = await attempt(c, `select count(*) from ${t}`);
        o[`${t}:update`] = await attempt(c, `update ${t} set company_id = company_id where company_id = $1`, [w.companyA]);
        o[`${t}:insert`] = await attempt(c, `insert into ${t} (company_id) values ($1)`, [w.companyA]);
      }
      o.void = await attempt(c, "update agreement set state = 'voided', void_reason = 'x' where id = $1", [r.agreement.id]);
      o.resolve = await attempt(c, "select * from resolve_signed_link($1)", ["0".repeat(64)]);
      o.context = await attempt(c, "select * from app_request_context()");
      o.holdAllows = await attempt(c, "select order_hold_allows($1, $2)", [w.companyA, r.projectId]);
      o.boundFiles = await attempt(c, "select delivery_bound_files($1, 'quote', $2, null)", [w.companyA, r.versionId]);
      return o;
    });
    expect(out.who).toBe("rooftec_web");
    const { who: _who, ...refusals } = out;
    expect(Object.entries(refusals).filter(([, v]) => v !== "42501")).toEqual([]);
    expect((await w.pool.query("select state from agreement where id = $1", [r.agreement.id])).rows[0].state).toBe("executed");
  });
});

/** An approved project with an agreement to two signers (the owner and a tenant), each sent the agreement by SMS and signed, with the oral notice recorded. */
async function readyTwoSigners(w: World) {
  const p = await approvedProject(w, false);
  const second = await seedContact(w, w.companyA, p.projectId, "Sam Tenant", "signer");
  const agreement = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }, { projectContactId: second.projectContactId, relationship: "tenant" }]);
  const expiry = await localDay(w, 7);
  for (const contact of [p.owner, second]) {
    await erecordsConsent(w, contact, p.projectId, "sms");
    await sendAgreementSms(w, { versionId: p.versionId, agreementId: agreement.id, contact, linkExpiresOn: expiry });
  }
  let revision = 0;
  for (const contact of [p.owner, second]) {
    const sig = await recordSignature(w, agreement, contact);
    expect(sig.status, JSON.stringify(sig.body)).toBe(201);
    revision = sig.body.agreement.revision;
  }
  return { ...p, second, agreement: await oralNotice(w, agreement.id, revision) };
}
