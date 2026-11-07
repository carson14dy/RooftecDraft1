import { randomUUID } from "node:crypto";

import { HOLD_UNKNOWN, RULES_PACK } from "@rooftec/domain/server";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { computeAgreementClocks } from "../../server/clocks";
import { withTenant } from "../../server/db";
import { execute, readyToExecute, setS49 } from "./agreement-helpers";
import { createWorld, hasDatabase, type World } from "./helpers";
import { ODD_PRICES, addPrices, syntheticFull } from "./quote-helpers";

// The T13 schema refuses what the rules forbid, even in raw SQL (plan section 9): grants and append-only tables, frozen
// bindings of an executed agreement and its documents, the hash CHECKs, the signing page held to simulated, the
// reserved evidence kinds, and the deadline rows' consistency with their own walk, start day and transaction.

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
        "acceptance_evidence_id", "cancellation_file_id", "cancellation_method", "cancellation_note", "cancellation_received_at", "cancellation_sent_at",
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

  it("refuses at commit an execution without its clocks and executed copies, and an execution record without an execution", async () => {
    const r = await readyToExecute(w);
    const run = (fn: (c: pg.PoolClient) => Promise<unknown>) =>
      withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, fn).then(() => "committed", (e: { code?: string; message?: string }) => `${e.code}: ${e.message}`);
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
});
