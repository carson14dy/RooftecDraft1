import { canonicalJson } from "@rooftec/domain";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { attemptWithMessage, approvedProject, prepareAgreement, sha256 } from "./agreement-helpers";
import { hasDatabase, type World } from "./helpers";
import { RULE_CAP_ON, RULE_CAP_OFF, asMember, executedAgreement, paymentsWorld, rawSchedule, splitThree, type ExecutedAgreement } from "./payment-sql-helpers";
import { key } from "./quote-helpers";

// T14 (P04; C.3, C.4, CG11, FX09, invariants 5, 9, 10): the payment ledger at the database layer. An inbound record per
// delivered event, a payment row that applies it once, and the money that counts as collected. Request SQL runs as
// rooftec_app under row-level security; the owner's pool only reads facts. Every value is synthetic.

const TABLES = ["inbound_event", "payment_event"];

/** A fresh event id with no long run of digits (a random hex id could hold 12 in a row, which the guard refuses as card-like). */
const evt = () => key("evt").replace(/[0-9]/g, (d) => "ghijklmnop"[Number(d)]!);

interface Pay {
  kind: string;
  amount: bigint;
  installment?: string | null;
  relatesTo?: string | null;
  payerType?: string;
  occurredOn?: string;
  tender?: string | null;
  reference?: string | null;
  payerContactId?: string | null;
}

/** The stage-1 decoded input as stored: canonicalJson, the amount a bigint ({"$n":"<cents>"}), absent optionals null. */
function payloadOf(p: Pay, simulatedEventId?: string): string {
  const common = {
    kind: p.kind,
    amount: p.amount,
    installment: p.installment ?? null,
    relatesTo: p.relatesTo ?? null,
    payerType: p.payerType ?? "homeowner",
    occurredOn: p.occurredOn ?? "2027-03-01",
  };
  return canonicalJson(
    simulatedEventId === undefined
      ? { ...common, payerContactId: p.payerContactId ?? null, tender: p.tender ?? null, reference: p.reference ?? null }
      : { ...common, eventId: simulatedEventId },
  );
}

async function rawInbound(
  c: pg.PoolClient,
  s: { agreementId: string; projectId: string; source?: string; mode?: string; eventId?: string; payload: string; conflictsWith?: string | null },
): Promise<string> {
  const source = s.source ?? "manual";
  const { rows } = await c.query<{ id: string }>(
    `insert into inbound_event (company_id, project_id, agreement_id, source, event_id, payload_canonical, payload_sha256, capability_mode, conflicts_with_id, received_by, received_xact)
     select a.company_id, $2::uuid, a.id, $3::inbound_source, $4, $5, $6, $7::capability_mode, $8::uuid, app_user_id(), 0 from agreement a where a.id = $1
     returning id`,
    [s.agreementId, s.projectId, source, s.eventId ?? evt(), s.payload, sha256(s.payload), s.mode ?? (source === "manual" ? "manual" : "simulated"), s.conflictsWith ?? null],
  );
  return rows[0]!.id;
}

async function rawPayment(
  c: pg.PoolClient,
  s: { inboundId: string; agreementId: string; projectId: string; scheduleId: string; kind: string; amount: bigint; installment?: string | null; relatesTo?: string | null; payerType?: string; occurredOn?: string; tender?: string | null; reference?: string | null; payerContactId?: string | null; mode?: string },
): Promise<string> {
  const { rows } = await c.query<{ id: string }>(
    `insert into payment_event (company_id, project_id, agreement_id, schedule_id, inbound_event_id, kind, amount_cents, installment_kind, relates_to_id, payer_type, payer_contact_id,
                                occurred_on, tender, reference, capability_mode, recorded_by, recorded_xact)
     select a.company_id, $2::uuid, a.id, $3::uuid, $4::uuid, $5::payment_event_kind, $6::bigint, $7::installment_kind, $8::uuid, $9::payer_type, $10::uuid,
            $11::date, $12, $13, $14::capability_mode, app_user_id(), 0 from agreement a where a.id = $1
     returning id`,
    [s.agreementId, s.projectId, s.scheduleId, s.inboundId, s.kind, s.amount.toString(), s.installment ?? null, s.relatesTo ?? null, s.payerType ?? "homeowner", s.payerContactId ?? null,
     s.occurredOn ?? "2027-03-01", s.tender ?? null, s.reference ?? null, s.mode ?? "manual"],
  );
  return rows[0]!.id;
}

interface Setup {
  e: ExecutedAgreement;
  sid: string;
  amounts: { deposit: bigint; progress: bigint; final: bigint };
}

describe.skipIf(!hasDatabase)("T14: inbound_event and payment_event", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentsWorld("t14ledger");
  });
  afterAll(async () => w?.close());

  /** A fresh executed agreement with one entered schedule (split in three unless amounts say otherwise). */
  async function fresh(over: { depositRule?: object; amounts?: (total: bigint) => { deposit: bigint; progress: bigint; final: bigint } } = {}): Promise<Setup> {
    const e = await executedAgreement(w);
    const amounts = over.amounts ? over.amounts(e.totalCents) : splitThree(e.totalCents);
    const sid = await asMember(w, w.ownerA, (c) => rawSchedule(c, { agreementId: e.agreementId, amounts, depositRule: over.depositRule }));
    return { e, sid, amounts };
  }

  /** Inbound row and payment row in the caller's transaction; returns the payment id. */
  async function recordIn(
    c: pg.PoolClient,
    s: Setup,
    p: Pay,
    o: { simulated?: boolean; scheduleId?: string; mode?: string; eventId?: string } = {},
  ): Promise<string> {
    const eventId = o.eventId ?? evt();
    const inboundId = await rawInbound(c, {
      agreementId: s.e.agreementId,
      projectId: s.e.projectId,
      source: o.simulated ? "simulated_provider" : "manual",
      eventId,
      payload: payloadOf(p, o.simulated ? eventId : undefined),
    });
    return rawPayment(c, { inboundId, agreementId: s.e.agreementId, projectId: s.e.projectId, scheduleId: o.scheduleId ?? s.sid, ...p, mode: o.mode ?? (o.simulated ? "simulated" : "manual") });
  }
  const record = (s: Setup, p: Pay, o: { simulated?: boolean } = {}) => asMember(w, w.ownerA, (c) => recordIn(c, s, p, o));
  /** The refusal (or "no error") of one inbound plus payment pair, rolled back. */
  const tryRecord = (s: Setup, p: Pay, o: { simulated?: boolean; scheduleId?: string; mode?: string } = {}) =>
    asMember(w, w.ownerA, (c) => attemptWithMessage(c, () => recordIn(c, s, p, o)));

  const companyOf = async (agreementId: string) => (await w.pool.query("select company_id from agreement where id = $1", [agreementId])).rows[0].company_id as string;
  const collected = async (s: Setup) =>
    BigInt((await w.pool.query("select money_collected($1, $2)::text as v", [await companyOf(s.e.agreementId), s.e.agreementId])).rows[0].v);
  const paid = async (s: Setup, kind: string) =>
    BigInt((await w.pool.query("select installment_paid_cents($1, $2, $3::installment_kind)::text as v", [await companyOf(s.e.agreementId), s.sid, kind])).rows[0].v);
  const dep = (s: Setup, extra: Partial<Pay> = {}): Pay => ({ kind: "settled", amount: s.amounts.deposit, installment: "deposit", ...extra });

  it("1. grants are insert and select to rooftec_app only; the guard, append-only, truncate, audit and link triggers are on; update, delete and truncate are refused", async () => {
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
    await asMember(w, w.ownerA, async (c) => {
      for (const t of TABLES) {
        for (const sql of [`update ${t} set company_id = company_id`, `delete from ${t}`, `truncate ${t}`]) {
          expect(await attemptWithMessage(c, sql), sql).toMatch(/^42501: /);
        }
      }
    });
  });

  it("2. capability_mode live is refused on both tables; a manual source with a simulated mode is refused", async () => {
    const s = await fresh();
    await asMember(w, w.ownerA, async (c) => {
      const live = await attemptWithMessage(c, () => rawInbound(c, { agreementId: s.e.agreementId, projectId: s.e.projectId, mode: "live", payload: payloadOf(dep(s)) }));
      expect(live).toMatch(/^23514: /);
      const mixed = await attemptWithMessage(c, () => rawInbound(c, { agreementId: s.e.agreementId, projectId: s.e.projectId, source: "manual", mode: "simulated", payload: payloadOf(dep(s)) }));
      expect(mixed).toMatch(/^23514: /);
      const inboundId = await rawInbound(c, { agreementId: s.e.agreementId, projectId: s.e.projectId, payload: payloadOf(dep(s)) });
      const livePay = await attemptWithMessage(c, () => rawPayment(c, { inboundId, agreementId: s.e.agreementId, projectId: s.e.projectId, scheduleId: s.sid, ...dep(s), mode: "live" }));
      expect(livePay).toMatch(/^23514: /);
    });
  });

  it("3. the same delivery twice, and a different payload under the same event id, are refused; a named conflict is kept and never applies", async () => {
    const s = await fresh();
    const eventId = evt();
    const a = payloadOf(dep(s));
    const b = payloadOf(dep(s, { amount: s.amounts.deposit - 1n }));
    await asMember(w, w.ownerA, async (c) => {
      const base = { agreementId: s.e.agreementId, projectId: s.e.projectId, eventId };
      const original = await rawInbound(c, { ...base, payload: a });
      expect(await attemptWithMessage(c, () => rawInbound(c, { ...base, payload: a }))).toMatch(/^23505: /);
      expect(await attemptWithMessage(c, () => rawInbound(c, { ...base, payload: b }))).toMatch(/^23505: /);
      expect(await attemptWithMessage(c, () => rawInbound(c, { ...base, payload: b, conflictsWith: original }))).toBe("no error");
      const other = await rawInbound(c, { agreementId: s.e.agreementId, projectId: s.e.projectId, payload: a });
      expect(await attemptWithMessage(c, () => rawInbound(c, { ...base, payload: b, conflictsWith: other }))).toMatch(/^23514: /);
      const conflict = await rawInbound(c, { ...base, payload: b, conflictsWith: original });
      const out = await attemptWithMessage(c, () => rawPayment(c, { inboundId: conflict, agreementId: s.e.agreementId, projectId: s.e.projectId, scheduleId: s.sid, ...dep(s, { amount: s.amounts.deposit - 1n }) }));
      expect(out).toMatch(/^42501: /);
    });
  });

  it("3b. invariant 9: an inbound event is applied once; a second payment row naming the same inbound event is refused (23505)", async () => {
    const s = await fresh();
    const eventId = evt();
    await asMember(w, w.ownerA, async (c) => {
      const inboundId = await rawInbound(c, { agreementId: s.e.agreementId, projectId: s.e.projectId, eventId, payload: payloadOf(dep(s)) });
      const again = () => rawPayment(c, { inboundId, agreementId: s.e.agreementId, projectId: s.e.projectId, scheduleId: s.sid, ...dep(s) });
      await again();
      expect(await attemptWithMessage(c, again)).toMatch(/^23505: .*payment_event_company_id_inbound_event_id_key/);
    });
    expect(await collected(s)).toBe(s.amounts.deposit);
  });

  it("4. card-like digits are refused in the tender, reference and eventId only; the payment columns carry the same check; a UUID ending in 12 digits is fine", async () => {
    const s = await fresh();
    await asMember(w, w.ownerA, async (c) => {
      for (const extra of [{ tender: "4111111111111111" }, { reference: "4111111111111111" }]) {
        const out = await attemptWithMessage(c, () => rawInbound(c, { agreementId: s.e.agreementId, projectId: s.e.projectId, payload: payloadOf(dep(s, extra)) }));
        expect(out, JSON.stringify(extra)).toMatch(/^23514: card_like: /);
      }
      const sim = "evt-123456789012";
      const out = await attemptWithMessage(c, () =>
        rawInbound(c, { agreementId: s.e.agreementId, projectId: s.e.projectId, source: "simulated_provider", eventId: sim, payload: payloadOf(dep(s), sim) }),
      );
      expect(out).toMatch(/^23514: card_like: /);
    });
    const defs = (await w.pool.query("select pg_get_constraintdef(oid) as d from pg_constraint where conrelid = 'payment_event'::regclass and contype = 'c'")).rows.map((r) => r.d as string);
    for (const col of ["tender", "reference"]) expect(defs.some((d) => d.includes(col) && d.includes("[0-9]{12,}")), col).toBe(true);
    const out = await tryRecord(s, { kind: "refund", amount: 100n, relatesTo: "00000000-0000-4000-8000-123456789012" });
    expect(out).toMatch(/^RT409: related_event: /);
  });

  it("5. an Estimator and a Crew member cannot enter an inbound row or a payment", async () => {
    const s = await fresh();
    const inboundId = await asMember(w, w.ownerA, (c) => rawInbound(c, { agreementId: s.e.agreementId, projectId: s.e.projectId, payload: payloadOf(dep(s)) }));
    for (const m of [w.estimatorA, w.crewA]) {
      await asMember(w, m, async (c) => {
        const inb = await attemptWithMessage(c, () => rawInbound(c, { agreementId: s.e.agreementId, projectId: s.e.projectId, payload: payloadOf(dep(s)) }));
        expect(inb).toMatch(/^42501: /);
        const pay = await attemptWithMessage(c, () => rawPayment(c, { inboundId, agreementId: s.e.agreementId, projectId: s.e.projectId, scheduleId: s.sid, ...dep(s) }));
        expect(pay).toMatch(/^42501: /);
      });
    }
  });

  it("6. a payment row is exactly its inbound payload and its inbound mode", async () => {
    const s = await fresh();
    await asMember(w, w.ownerA, async (c) => {
      const inboundId = await rawInbound(c, { agreementId: s.e.agreementId, projectId: s.e.projectId, payload: payloadOf(dep(s)) });
      const base = { inboundId, agreementId: s.e.agreementId, projectId: s.e.projectId, scheduleId: s.sid };
      expect(await attemptWithMessage(c, () => rawPayment(c, { ...base, ...dep(s, { amount: s.amounts.deposit + 1n }) }))).toMatch(/^42501: /);
      expect(await attemptWithMessage(c, () => rawPayment(c, { ...base, ...dep(s), mode: "simulated" }))).toMatch(/^42501: /);
      expect(await attemptWithMessage(c, () => rawPayment(c, { ...base, ...dep(s), reference: "sneaked in" }))).toMatch(/^42501: /);
      expect(await attemptWithMessage(c, () => rawPayment(c, { ...base, ...dep(s) }))).toBe("no error");
    });
  });

  it("7. FX09-b: a settled deposit less a refund is what was collected, and what the deposit installment has paid", async () => {
    const s = await fresh();
    const settled = await record(s, dep(s));
    expect(await collected(s)).toBe(s.amounts.deposit);
    const refund = s.amounts.deposit > 50_000n ? 50_000n : s.amounts.deposit / 6n;
    await record(s, { kind: "refund", amount: refund, relatesTo: settled });
    expect(await collected(s)).toBe(s.amounts.deposit - refund);
    expect(await paid(s, "deposit")).toBe(s.amounts.deposit - refund);
    expect(await paid(s, "progress")).toBe(0n);
  });

  it("8. a pending row counts for nothing, a failure resolves it once with its own amount", async () => {
    const s = await fresh();
    const P = s.amounts.progress;
    const pending = await record(s, { kind: "pending", amount: P, installment: "progress" });
    expect(await collected(s)).toBe(0n);
    await record(s, { kind: "failed", amount: P, relatesTo: pending });
    expect(await collected(s)).toBe(0n);
    expect(await tryRecord(s, { kind: "settled", amount: P, relatesTo: pending })).toMatch(/^RT409: already_resolved: /);
    const second = await record(s, { kind: "pending", amount: P, installment: "progress" });
    expect(await tryRecord(s, { kind: "failed", amount: P - 1n, relatesTo: second })).toMatch(/^RT409: amount_mismatch: /);
    expect(await tryRecord(s, { kind: "failed", amount: P, relatesTo: second })).toBe("no error");
  });

  it("9. CG11 (FX09-g): held and released by a mortgagee count for nothing until a settled row relates to the release", async () => {
    const s = await fresh();
    const H = s.amounts.final;
    const held = await record(s, { kind: "held_by_mortgagee", amount: H, installment: "final", payerType: "mortgagee" });
    expect(await collected(s)).toBe(0n);
    const released = await record(s, { kind: "released_by_mortgagee", amount: H, relatesTo: held, payerType: "mortgagee" });
    expect(await collected(s)).toBe(0n);
    expect(await tryRecord(s, { kind: "settled", amount: H, relatesTo: held, payerType: "mortgagee" })).toMatch(/^RT409: wrong_related_kind: /);
    await record(s, { kind: "settled", amount: H, relatesTo: released, payerType: "mortgagee" });
    expect(await collected(s)).toBe(H);
    expect(await paid(s, "final")).toBe(H);
  });

  it("10. a simulated settled row never counts as collected", async () => {
    const s = await fresh();
    await record(s, dep(s), { simulated: true });
    expect(await collected(s)).toBe(0n);
    expect(await paid(s, "deposit")).toBe(0n);
    const row = await w.pool.query("select capability_mode from payment_event where agreement_id = $1", [s.e.agreementId]);
    expect(row.rows.map((r) => r.capability_mode)).toEqual(["simulated"]);
  });

  it("11. refunds and reversals: the domain's refusals, in SQL", async () => {
    const s = await fresh();
    const S = s.amounts.deposit;
    const settled = await record(s, dep(s));
    expect(await tryRecord(s, { kind: "refund", amount: S + 1n, relatesTo: settled })).toMatch(/^RT409: exceeds_settled: /);
    const pending = await record(s, { kind: "pending", amount: s.amounts.progress, installment: "progress" });
    expect(await tryRecord(s, { kind: "refund", amount: 100n, relatesTo: pending })).toMatch(/^RT409: wrong_related_kind: /);
    expect(await tryRecord(s, { kind: "reversal", amount: S - 1n, relatesTo: settled })).toMatch(/^RT409: reversal_not_full: /);
    expect(await tryRecord(s, { kind: "refund", amount: 100n, relatesTo: "11111111-1111-4111-8111-111111111111" })).toMatch(/^RT409: related_event: /);
    const simulated = await record(s, dep(s), { simulated: true });
    expect(await tryRecord(s, { kind: "refund", amount: 100n, relatesTo: simulated })).toMatch(/^RT409: mode_mismatch: /);
    await record(s, { kind: "reversal", amount: S, relatesTo: settled });
    expect(await collected(s)).toBe(0n);
    expect(await tryRecord(s, { kind: "reversal", amount: S, relatesTo: settled })).toMatch(/^RT409: already_reversed: /);
    expect(await tryRecord(s, { kind: "refund", amount: 1n, relatesTo: settled })).toMatch(/^RT409: already_reversed: /);
  });

  it("12. no schedule is no_schedule; an agreement that is only approved takes no inbound row", async () => {
    const e = await executedAgreement(w);
    const bare: Setup = { e, sid: "00000000-0000-4000-8000-000000000001", amounts: splitThree(e.totalCents) };
    expect(await tryRecord(bare, dep(bare))).toMatch(/^RT409: no_schedule: /);
    const p = await approvedProject(w, false);
    const a = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
    const total = BigInt((await w.pool.query("select total_cents::text as t from estimate_version where id = $1", [p.versionId])).rows[0].t);
    await asMember(w, w.ownerA, async (c) => {
      const out = await attemptWithMessage(c, () => rawInbound(c, { agreementId: a.id, projectId: p.projectId, payload: payloadOf({ kind: "settled", amount: total, installment: "deposit" }) }));
      expect(out).toMatch(/^RT409: not_executed: /);
    });
  });

  it("13. a cancelled agreement takes a refund and a full reversal, and no new settled row", async () => {
    const s = await fresh();
    const S = s.amounts.deposit;
    const settled = await record(s, dep(s));
    // An inbound settled row that arrived before the cancellation and was not yet applied.
    const progressPay: Pay = { kind: "settled", amount: s.amounts.progress, installment: "progress" };
    const early = await asMember(w, w.ownerA, (c) => rawInbound(c, { agreementId: s.e.agreementId, projectId: s.e.projectId, payload: payloadOf(progressPay) }));
    const sent = new Date(Date.now() - 3600_000).toISOString();
    const got = new Date(Date.now() - 1800_000).toISOString();
    const c = await w.request(w.ownerA, "POST", `/api/agreements/${s.e.agreementId}/cancellation`, { customerSentAt: sent, receivedAt: got, method: "mail", note: "Synthetic: notice by mail", revision: s.e.revision });
    expect(c.status, JSON.stringify(c.body)).toBe(200);
    expect(c.body.agreement.state).toBe("cancelled");
    await record(s, { kind: "refund", amount: 1000n, relatesTo: settled });
    expect(await tryRecord(s, { kind: "settled", amount: s.amounts.progress, installment: "progress" })).toMatch(/^RT409: not_executed: /);
    await asMember(w, w.ownerA, async (c) => {
      // Each layer on its own: the inbound guard refuses a new settled delivery, and the payment guard refuses to apply
      // the one that arrived before the cancellation.
      expect(await attemptWithMessage(c, () => rawInbound(c, { agreementId: s.e.agreementId, projectId: s.e.projectId, payload: payloadOf(progressPay) }))).toMatch(/^RT409: not_executed: /);
      const apply = () => rawPayment(c, { inboundId: early, agreementId: s.e.agreementId, projectId: s.e.projectId, scheduleId: s.sid, ...progressPay });
      expect(await attemptWithMessage(c, apply)).toMatch(/^RT409: not_executed: /);
    });
    await record(s, { kind: "reversal", amount: S - 1000n, relatesTo: settled });
    expect(await collected(s)).toBe(0n);
  });

  it("14. the deposit cap: a settled deposit at the cap is accepted, one cent more is not; with the cap off it is", async () => {
    const on = await fresh({
      depositRule: RULE_CAP_ON,
      amounts: (total) => {
        const cap = total / 10n < 100000n ? total / 10n : 100000n;
        const progress = (total - cap) / 2n;
        return { deposit: cap, progress, final: total - cap - progress };
      },
    });
    const capRow = await w.pool.query("select least(money_pct_half_up($1::bigint, 100000), 100000::bigint)::text as v", [on.e.totalCents.toString()]);
    expect(on.amounts.deposit.toString()).toBe(capRow.rows[0].v);
    await record(on, dep(on));
    expect(await tryRecord(on, { kind: "settled", amount: 1n, installment: "deposit" })).toMatch(/^RT409: deposit_over_cap: /);
    const off = await fresh({ depositRule: RULE_CAP_OFF });
    await record(off, dep(off));
    expect(await tryRecord(off, { kind: "settled", amount: 1n, installment: "deposit" })).toBe("no error");
  });

  it("15. company B sees none of company A's inbound or payment rows", async () => {
    const s = await fresh();
    await record(s, dep(s));
    for (const t of TABLES) expect(Number((await w.pool.query(`select count(*)::int as n from ${t}`)).rows[0].n), t).toBeGreaterThan(0);
    await asMember(w, w.ownerB, async (c) => {
      for (const t of TABLES) expect((await c.query(`select 1 from ${t}`)).rowCount, t).toBe(0);
    });
  });

  it("16. eight refunds of a sixth of a settled deposit at once: six succeed and the other two are exceeds_settled", async () => {
    const s = await fresh();
    const D = s.amounts.deposit;
    const r = D / 6n;
    const settled = await record(s, dep(s));
    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        asMember(w, w.ownerA, (c) => recordIn(c, s, { kind: "refund", amount: r, relatesTo: settled })).then(
          () => "ok",
          (e: { code?: string; message?: string }) => `${e.code}: ${e.message}`,
        ),
      ),
    );
    expect(results.filter((x) => x === "ok").length, results.join(" | ")).toBe(6);
    for (const f of results.filter((x) => x !== "ok")) expect(f).toMatch(/^RT409: exceeds_settled: /);
    const sum = BigInt((await w.pool.query("select coalesce(sum(amount_cents), 0)::text as v from payment_event where relates_to_id = $1 and kind = 'refund'", [settled])).rows[0].v);
    expect(sum).toBeLessThanOrEqual(D);
    expect(sum).toBe(r * 6n);
    expect(await collected(s)).toBe(D - r * 6n);
  });
});
