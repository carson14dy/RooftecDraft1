import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { attemptWithMessage, prepareAgreement, approvedProject } from "./agreement-helpers";
import { hasDatabase, type World } from "./helpers";
import { RULE_CAP_OFF, RULE_CAP_ON, asMember, executedAgreement, paymentsWorld, rawSchedule, splitThree } from "./payment-sql-helpers";

// T14 (P04; C.3, C.4, FX09): the installment schedule at the database layer. Request SQL runs as rooftec_app under
// row-level security; the owner's pool only reads facts.

const TABLES = ["payment_schedule", "installment"];

describe.skipIf(!hasDatabase)("T14: payment_schedule and installment", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentsWorld("t14sched");
  });
  afterAll(async () => w?.close());

  const countOf = async (table: string, agreementId: string) =>
    Number((await w.pool.query(`select count(*)::int as n from ${table} where agreement_id = $1`, [agreementId])).rows[0].n);

  it("1. grants are insert and select to rooftec_app only; the guard, append-only, truncate, audit and link triggers are on", async () => {
    for (const t of TABLES) {
      const g = await w.pool.query("select privilege_type from information_schema.role_table_grants where grantee = 'rooftec_app' and table_name = $1 order by 1", [t]);
      expect(g.rows.map((r) => r.privilege_type)).toEqual(["INSERT", "SELECT"]);
      const cp = await w.pool.query("select 1 from information_schema.column_privileges where grantee = 'rooftec_app' and table_name = $1 and privilege_type = 'UPDATE'", [t]);
      expect(cp.rowCount).toBe(0);
      const web = await w.pool.query("select 1 from information_schema.role_table_grants where grantee = 'rooftec_web' and table_name = $1", [t]);
      expect(web.rowCount).toBe(0);
      const trg = await w.pool.query("select tgname from pg_trigger where tgrelid = $1::regclass and tgenabled = 'O' order by 1", [t]);
      const names = trg.rows.map((r) => r.tgname as string);
      for (const n of [`${t}_guard`, `${t}_append_only`, `${t}_no_truncate`, `${t}_audit`, "refuse_link_writes"]) expect(names, `${t} ${n}`).toContain(n);
    }
  });

  it("2. update, delete and truncate are refused to the request role", async () => {
    await asMember(w, w.ownerA, async (c) => {
      for (const t of TABLES) {
        for (const sql of [`update ${t} set company_id = company_id`, `delete from ${t}`, `truncate ${t}`]) {
          expect(await attemptWithMessage(c, sql), sql).toMatch(/^42501: /);
        }
      }
    });
  });

  it("3. money_pct_half_up matches mulDivHalfUp with d = 1,000,000", async () => {
    const vectors: Array<[string, string, string]> = [["1000000", "100000", "100000"], ["925000", "100000", "92500"], ["925000", "400000", "370000"], ["999999", "100000", "100000"], ["0", "100000", "0"]];
    for (const [cents, pct, want] of vectors) {
      const r = await w.pool.query("select money_pct_half_up($1::bigint, $2::bigint)::text as v", [cents, pct]);
      expect(r.rows[0].v, `${cents} x ${pct}`).toBe(want);
    }
    await asMember(w, w.ownerA, async (c) => {
      expect(await attemptWithMessage(c, "select money_pct_half_up(-1, 100000)")).toMatch(/^23514: /);
      expect(await attemptWithMessage(c, "select money_pct_half_up(100, -1)")).toMatch(/^23514: /);
      expect(await attemptWithMessage(c, "select money_pct_half_up(null, 1)")).toMatch(/^23514: /);
    });
  });

  it("4. a schedule that sums to the contract commits with cap_check not_checked_mny7_unset, and is audited", async () => {
    const e = await executedAgreement(w);
    const id = await asMember(w, w.ownerA, (c) => rawSchedule(c, { agreementId: e.agreementId, amounts: splitThree(e.totalCents) }));
    const row = await w.pool.query("select cap_check, contract_cents::text as c, created_xact > 0 as forced from payment_schedule where id = $1", [id]);
    expect(row.rows[0]).toMatchObject({ cap_check: "not_checked_mny7_unset", c: e.totalCents.toString(), forced: true });
    expect(await countOf("installment", e.agreementId)).toBe(3);
    const audit = await w.pool.query("select 1 from audit_event where table_name = 'payment_schedule' and action = 'insert' and record_id = $1", [id]);
    expect(audit.rowCount).toBe(1);
  });

  it("5. a sum one cent short or over is refused at commit with sum_mismatch, and nothing remains", async () => {
    const e = await executedAgreement(w);
    for (const delta of [-1n, 1n]) {
      const a = splitThree(e.totalCents);
      const amounts = { ...a, final: a.final + delta };
      await expect(asMember(w, w.ownerA, (c) => rawSchedule(c, { agreementId: e.agreementId, amounts }))).rejects.toMatchObject({
        code: "23514",
        message: expect.stringContaining("sum_mismatch"),
      });
    }
    expect(await countOf("payment_schedule", e.agreementId)).toBe(0);
    expect(await countOf("installment", e.agreementId)).toBe(0);
  });

  it("6. only two installments is refused at commit, even when the two add up to the contract", async () => {
    const e = await executedAgreement(w);
    const a = splitThree(e.totalCents);
    const two = { deposit: a.deposit, progress: e.totalCents - a.deposit, final: 1n };
    await expect(asMember(w, w.ownerA, (c) => rawSchedule(c, { agreementId: e.agreementId, amounts: two, skipKinds: ["final"] }))).rejects.toMatchObject({
      code: "23514",
      message: expect.stringContaining("exactly one deposit, one progress and one final"),
    });
    expect(await countOf("payment_schedule", e.agreementId)).toBe(0);
  });

  it("7. with the cap on, the deposit may be the lesser of the percent and the dollar cap, and not a cent more", async () => {
    const e = await executedAgreement(w);
    const cap = BigInt((await w.pool.query("select least(money_pct_half_up($1::bigint, 100000), 100000::bigint)::text as v", [e.totalCents.toString()])).rows[0].v);
    const over = { deposit: cap + 1n, progress: 0n, final: 0n };
    over.progress = (e.totalCents - over.deposit) / 2n;
    over.final = e.totalCents - over.deposit - over.progress;
    await expect(asMember(w, w.ownerA, (c) => rawSchedule(c, { agreementId: e.agreementId, amounts: over, depositRule: RULE_CAP_ON }))).rejects.toMatchObject({
      code: "RT409",
      message: expect.stringContaining("deposit_over_cap"),
    });
    expect(await countOf("payment_schedule", e.agreementId)).toBe(0);
    const ok = { deposit: cap, progress: 0n, final: 0n };
    ok.progress = (e.totalCents - cap) / 2n;
    ok.final = e.totalCents - cap - ok.progress;
    const id = await asMember(w, w.ownerA, (c) => rawSchedule(c, { agreementId: e.agreementId, amounts: ok, depositRule: RULE_CAP_ON }));
    expect((await w.pool.query("select cap_check from payment_schedule where id = $1", [id])).rows[0].cap_check).toBe("passed");
  });

  it("8. a forged contract is refused at insert", async () => {
    const e = await executedAgreement(w);
    const forged = e.totalCents + 3n;
    await asMember(w, w.ownerA, async (c) => {
      const out = await attemptWithMessage(c, () => rawSchedule(c, { agreementId: e.agreementId, amounts: splitThree(forged), contractCents: forged }));
      expect(out).toMatch(/^42501: /);
    });
  });

  it("9. an agreement that is only approved takes no schedule: not_executed", async () => {
    const p = await approvedProject(w, false);
    const a = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
    const total = BigInt((await w.pool.query("select total_cents::text as t from estimate_version where id = $1", [p.versionId])).rows[0].t);
    await asMember(w, w.ownerA, async (c) => {
      const out = await attemptWithMessage(c, () => rawSchedule(c, { agreementId: a.id, amounts: splitThree(total) }));
      expect(out).toMatch(/^RT409: not_executed: /);
    });
  });

  it("10. a new schedule supersedes the current one; a second number 2, or number 1 again, is refused", async () => {
    const e = await executedAgreement(w);
    const first = await asMember(w, w.ownerA, (c) => rawSchedule(c, { agreementId: e.agreementId, amounts: splitThree(e.totalCents) }));
    const second = await asMember(w, w.ownerA, (c) => rawSchedule(c, { agreementId: e.agreementId, amounts: splitThree(e.totalCents), scheduleNumber: 2, supersedesId: first }));
    expect((await w.pool.query("select supersedes_id from payment_schedule where id = $1", [second])).rows[0].supersedes_id).toBe(first);
    await asMember(w, w.ownerA, async (c) => {
      const again = await attemptWithMessage(c, () => rawSchedule(c, { agreementId: e.agreementId, amounts: splitThree(e.totalCents), scheduleNumber: 2, supersedesId: first }));
      expect(again).toMatch(/^(RT409: schedule_moved: |23505: )/);
      const redo = await attemptWithMessage(c, () => rawSchedule(c, { agreementId: e.agreementId, amounts: splitThree(e.totalCents), scheduleNumber: 1 }));
      expect(redo).toMatch(/^(RT409: schedule_moved: |23505: )/);
      const three = await attemptWithMessage(c, () => rawSchedule(c, { agreementId: e.agreementId, amounts: splitThree(e.totalCents), scheduleNumber: 3, supersedesId: first }));
      expect(three).toMatch(/^RT409: schedule_moved: /);
    });
  });

  it("11. installments only with their schedule; a deposit takes no lien waiver; a malformed rule is a check failure; cap_check fits the rule", async () => {
    const e = await executedAgreement(w);
    const id = await asMember(w, w.ownerA, (c) => rawSchedule(c, { agreementId: e.agreementId, amounts: splitThree(e.totalCents) }));
    await asMember(w, w.ownerA, async (c) => {
      const late = await attemptWithMessage(c,
        `insert into installment (company_id, schedule_id, agreement_id, kind, amount_cents, due_upon, lien_waiver_point, created_by, created_xact)
         select company_id, id, agreement_id, 'deposit', 1, 'x', 'none', app_user_id(), 0 from payment_schedule where id = $1`, [id]);
      expect(late).toMatch(/^42501: /);
    });
    // A deposit takes no lien waiver: checked in the schedule's own transaction, where the guard lets the row through.
    const e3 = await executedAgreement(w);
    await asMember(w, w.ownerA, async (c) => {
      const sid = await rawSchedule(c, { agreementId: e3.agreementId, amounts: splitThree(e3.totalCents), skipKinds: ["deposit"] });
      const lien = await attemptWithMessage(c,
        `insert into installment (company_id, schedule_id, agreement_id, kind, amount_cents, due_upon, lien_waiver_point, created_by, created_xact)
         select company_id, id, agreement_id, 'deposit', 1, 'x', 'progress', app_user_id(), 0 from payment_schedule where id = $1`, [sid]);
      expect(lien).toMatch(/^23514: /);
      // The refused row left a gap; fill it so the transaction commits.
      await c.query(
        `insert into installment (company_id, schedule_id, agreement_id, kind, amount_cents, due_upon, lien_waiver_point, created_by, created_xact)
         select company_id, id, agreement_id, 'deposit', $2::bigint, 'at signing', 'none', app_user_id(), 0 from payment_schedule where id = $1`,
        [sid, splitThree(e3.totalCents).deposit.toString()],
      );
    });
    const e2 = await executedAgreement(w);
    await asMember(w, w.ownerA, async (c) => {
      const bad = await attemptWithMessage(c, () => rawSchedule(c, { agreementId: e2.agreementId, amounts: splitThree(e2.totalCents), depositRule: { cap: "on", percent: "abc", maxCents: "1" }, capCheck: "passed" }));
      expect(bad).toMatch(/^23514: /);
      const lienKind = await attemptWithMessage(c, () => rawSchedule(c, { agreementId: e2.agreementId, amounts: splitThree(e2.totalCents), lienWaiver: { progress: "final" } }));
      expect(lienKind).toMatch(/^23514: /);
      const mismatch = await attemptWithMessage(c, () => rawSchedule(c, { agreementId: e2.agreementId, amounts: splitThree(e2.totalCents), capCheck: "passed" }));
      expect(mismatch).toMatch(/^23514: /);
      const off = await attemptWithMessage(c, () => rawSchedule(c, { agreementId: e2.agreementId, amounts: splitThree(e2.totalCents), depositRule: RULE_CAP_OFF, capCheck: "passed" }));
      expect(off).toMatch(/^23514: /);
    });
  });

  it("12. an Estimator and a Crew member cannot enter a schedule", async () => {
    const e = await executedAgreement(w);
    for (const m of [w.estimatorA, w.crewA]) {
      await asMember(w, m, async (c) => {
        // The schedule row alone, so the refusal is the schedule guard's and not the installment guard's.
        const out = await attemptWithMessage(c, () => rawSchedule(c, { agreementId: e.agreementId, amounts: splitThree(e.totalCents), skipKinds: ["deposit", "progress", "final"] }));
        expect(out).toMatch(/^42501: only an active Owner\/Admin enters an installment schedule/);
        const full = await attemptWithMessage(c, () => rawSchedule(c, { agreementId: e.agreementId, amounts: splitThree(e.totalCents) }));
        expect(full).toMatch(/^42501: /);
      });
    }
  });

  it("13. company B sees none of company A's schedules or installments", async () => {
    const e = await executedAgreement(w);
    await asMember(w, w.ownerA, (c) => rawSchedule(c, { agreementId: e.agreementId, amounts: splitThree(e.totalCents) }));
    expect(Number((await w.pool.query("select count(*)::int as n from payment_schedule")).rows[0].n)).toBeGreaterThan(0);
    await asMember(w, w.ownerB, async (c) => {
      for (const t of TABLES) expect((await c.query(`select 1 from ${t}`)).rowCount, t).toBe(0);
    });
  });
});
