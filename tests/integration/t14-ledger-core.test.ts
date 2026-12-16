import { canonicalJson, type InstallmentKind } from "@rooftec/domain";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createSchedule, currentSchedule, loadLedger, paymentEvents, type ScheduleInput } from "../../server/payment-ledger";
import { getAgreement } from "../../server/agreements";
import { readyToExecute, sha256 } from "./agreement-helpers";
import { hasDatabase, type World } from "./helpers";
import { asMember, executedAgreement, paymentsWorld, splitThree, type ExecutedAgreement } from "./payment-sql-helpers";
import { SYNTHETIC_CAP_ON, key, realPayments, syntheticPayments } from "./quote-helpers";

// T14 stage 3 (O2a): the schedule and ledger-read library, called as functions inside a request session (role rooftec_app,
// row-level security applies). invoicedThrough and credits through real invoices are covered later by the route tests (O9).
// Every value is synthetic.

const evt = () => key("evt").replace(/[0-9]/g, (d) => "ghijklmnop"[Number(d)]!);
type Amounts = { deposit: bigint; progress: bigint; final: bigint };

const inputOf = (amounts: Amounts): ScheduleInput => ({
  amounts,
  dueUpon: { deposit: "at signing", progress: "at material delivery", final: "at completion" },
  dueOn: { deposit: null, progress: null, final: null },
});

describe.skipIf(!hasDatabase)("T14 stage 3: payment-ledger library", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentsWorld("t14core");
  });
  afterAll(async () => w?.close());

  const meta = (k = key("sch")) => ({ key: k, requestSha256: sha256(k) });
  const create = (ea: ExecutedAgreement, amounts: Amounts, settings = syntheticPayments("t14core"), m = meta()) =>
    asMember(w, w.ownerA, (c) => createSchedule(c, ea.agreementId, inputOf(amounts), m, settings));
  const refused = async (p: Promise<unknown>) => {
    try {
      await p;
    } catch (e) {
      const x = e as { status?: number; code?: string };
      return `${x.status}:${x.code}`;
    }
    return "no error";
  };

  it("1. unset MNY-7: capCheck not_checked_mny7_unset, rule unset, the settings version, number 1, lien points fixed per kind", async () => {
    const ea = await executedAgreement(w);
    const { schedule, replayed } = await create(ea, splitThree(ea.totalCents), realPayments);
    expect(replayed).toBe(false);
    expect(schedule.capCheck).toBe("not_checked_mny7_unset");
    expect(schedule.depositRule).toEqual({ rule: "unset" });
    expect(schedule.settingsVersion).toBe(realPayments.version);
    expect(schedule.number).toBe(1);
    expect(schedule.supersedesId).toBeNull();
    expect(schedule.contractCents).toBe(ea.totalCents);
    expect(schedule.installments.deposit.lienWaiver).toBe("none");
    expect(schedule.installments.progress.lienWaiver).toBe("progress");
    expect(schedule.installments.final.lienWaiver).toBe("final");
    expect(schedule.installments.progress.dueUpon).toBe("at material delivery");
    expect(schedule.installments.final.amountCents).toBe(splitThree(ea.totalCents).final);
    const read = await asMember(w, w.ownerA, (c) => currentSchedule(c, ea.agreementId));
    expect(read).toEqual(schedule);
  });

  it("2. cap off: no_cap", async () => {
    const ea = await executedAgreement(w);
    const { schedule } = await create(ea, splitThree(ea.totalCents));
    expect(schedule.capCheck).toBe("no_cap");
    expect(schedule.depositRule).toEqual({ cap: "off" });
  });

  it("3. cap on: a deposit over the lesser of the percent and the dollar cap warns (payment.deposit_over_cap, gates 2); at the cap it passes", async () => {
    const ea = await executedAgreement(w);
    const T = ea.totalCents;
    const byPercent = (2n * T * 100000n + 1000000n) / 2000000n; // mulDivHalfUp(T, 10%, 100%)
    const cap = byPercent < 100000n ? byPercent : 100000n;
    const settings = syntheticPayments("t14core", { depositRule: SYNTHETIC_CAP_ON });
    const progress = (T - cap) / 2n;
    const over = { deposit: cap + 1n, progress, final: T - cap - 1n - progress };
    expect(await refused(create(ea, over, settings))).toBe("409:acknowledge_required");
    const { schedule } = await create(ea, { deposit: cap, progress, final: T - cap - progress }, settings);
    expect(schedule.capCheck).toBe("passed");
    expect(schedule.depositRule).toEqual({ cap: "on", percent: "100000", maxCents: "100000" });
  });

  it("4. a wrong sum is 400 sum_mismatch and a zero installment is 400 invalid", async () => {
    const ea = await executedAgreement(w);
    const a = splitThree(ea.totalCents);
    expect(await refused(create(ea, { ...a, final: a.final - 1n }))).toBe("400:sum_mismatch");
    expect(await refused(create(ea, { deposit: 0n, progress: a.progress, final: a.final + a.deposit }))).toBe("400:invalid");
  });

  it("5. the same key and request is replayed (one row); the same key with another request is 409 key_reused", async () => {
    const ea = await executedAgreement(w);
    const a = splitThree(ea.totalCents);
    const m = meta();
    const first = await create(ea, a, undefined, m);
    const again = await create(ea, a, undefined, m);
    expect(again.replayed).toBe(true);
    expect(again.schedule.id).toBe(first.schedule.id);
    const n = await w.pool.query("select count(*)::int as n from payment_schedule where agreement_id = $1", [ea.agreementId]);
    expect(n.rows[0].n).toBe(1);
    expect(await refused(create(ea, a, undefined, { key: m.key, requestSha256: sha256("other") }))).toBe("409:key_reused");
  });

  it("6. a second schedule is number 2 and supersedes the first", async () => {
    const ea = await executedAgreement(w);
    const first = await create(ea, splitThree(ea.totalCents));
    const T = ea.totalCents;
    const second = await create(ea, { deposit: T / 5n, progress: T / 5n, final: T - 2n * (T / 5n) });
    expect(second.schedule.number).toBe(2);
    expect(second.schedule.supersedesId).toBe(first.schedule.id);
    expect((await asMember(w, w.ownerA, (c) => currentSchedule(c, ea.agreementId)))?.id).toBe(second.schedule.id);
  });

  it("7. an agreement that is not executed has no contract to schedule: 409 not_executed, saying to execute it first (gates 2: a cancelled agreement warns instead)", async () => {
    const r = await readyToExecute(w);
    const T = BigInt((await w.pool.query("select total_cents::text as t from estimate_version where id = $1", [r.versionId])).rows[0].t);
    const ea = { agreementId: r.agreement.id } as ExecutedAgreement;
    expect(await refused(create(ea, splitThree(T)))).toBe("409:not_executed");
  });

  it("8. a ledger with no schedule: the contract is the version's total and the installments are unknown, naming MNY-7 and MNY-8", async () => {
    const ea = await executedAgreement(w);
    const f = await asMember(w, w.ownerA, async (c) => loadLedger(c, await getAgreement(c, ea.agreementId)));
    expect(f.schedule).toBeNull();
    expect(f.events).toEqual([]);
    expect(f.invoicedThrough).toBeNull();
    expect(f.summary.contract).toBe(ea.totalCents);
    expect(f.summary.perInstallment.deposit.amount).toEqual({ known: false, reason: "installment amounts not set (MNY-7)" });
    expect(f.summary.remainingNotInvoiced).toEqual({ known: false, reason: "installment amounts not set (MNY-7)" });
    expect(f.summary.payout).toEqual({ known: false, reason: "no payment provider: MNY-8 off" });
  });

  // ---- raw inbound and payment rows (the shapes of t14-ledger-sql.test.ts) ----
  interface Pay { kind: string; amount: bigint; installment?: InstallmentKind | null; relatesTo?: string | null; payerType?: string }
  async function raw(c: pg.PoolClient, ea: ExecutedAgreement, scheduleId: string, p: Pay, simulated = false): Promise<string> {
    const eventId = evt();
    const common = { kind: p.kind, amount: p.amount, installment: p.installment ?? null, relatesTo: p.relatesTo ?? null, payerType: p.payerType ?? "homeowner", occurredOn: "2027-03-01" };
    const payload = canonicalJson(simulated ? { ...common, eventId } : { ...common, payerContactId: null, tender: null, reference: null });
    const ib = await c.query<{ id: string }>(
      `insert into inbound_event (company_id, project_id, agreement_id, source, event_id, payload_canonical, payload_sha256, capability_mode, conflicts_with_id, received_by, received_xact)
       select a.company_id, $2::uuid, a.id, $3::inbound_source, $4, $5, $6, $7::capability_mode, null, app_user_id(), 0 from agreement a where a.id = $1
       returning id`,
      [ea.agreementId, ea.projectId, simulated ? "simulated_provider" : "manual", eventId, payload, sha256(payload), simulated ? "simulated" : "manual"],
    );
    const { rows } = await c.query<{ id: string }>(
      `insert into payment_event (company_id, project_id, agreement_id, schedule_id, inbound_event_id, kind, amount_cents, installment_kind, relates_to_id, payer_type, payer_contact_id,
                                  occurred_on, tender, reference, capability_mode, recorded_by, recorded_xact)
       select a.company_id, $2::uuid, a.id, $3::uuid, $4::uuid, $5::payment_event_kind, $6::bigint, $7::installment_kind, $8::uuid, $9::payer_type, null,
              '2027-03-01'::date, null, null, $10::capability_mode, app_user_id(), 0 from agreement a where a.id = $1
       returning id`,
      [ea.agreementId, ea.projectId, scheduleId, ib.rows[0]!.id, p.kind, p.amount.toString(), p.installment ?? null, p.relatesTo ?? null, p.payerType ?? "homeowner", simulated ? "simulated" : "manual"],
    );
    return rows[0]!.id;
  }

  it("9. a ledger with rows: collected, refunded, simulated, pending and held come from payment_event; parents come first", async () => {
    const ea = await executedAgreement(w);
    const a = splitThree(ea.totalCents);
    const { schedule } = await create(ea, a);
    const D = a.deposit;
    const refund = D / 6n;
    const ids = await asMember(w, w.ownerA, async (c) => {
      // The refund is inserted after its parent; a later row names an earlier one, so insertion order is already valid. Order by
      // the library must still hold parents first.
      const settled = await raw(c, ea, schedule.id, { kind: "settled", amount: D, installment: "deposit" });
      const ref = await raw(c, ea, schedule.id, { kind: "refund", amount: refund, relatesTo: settled });
      const sim = await raw(c, ea, schedule.id, { kind: "settled", amount: a.progress, installment: "progress" }, true);
      const held = await raw(c, ea, schedule.id, { kind: "held_by_mortgagee", amount: a.final, installment: "final", payerType: "mortgagee" });
      const pend = await raw(c, ea, schedule.id, { kind: "pending", amount: a.progress, installment: "progress" });
      return { settled, ref, sim, held, pend };
    });
    const f = await asMember(w, w.ownerA, async (c) => loadLedger(c, await getAgreement(c, ea.agreementId)));
    expect(f.summary.collected).toBe(D - refund);
    expect(f.summary.refunded).toBe(refund);
    expect(f.summary.outstanding).toBe(ea.totalCents - (D - refund));
    expect(f.summary.simulated).toBe(a.progress);
    expect(f.summary.heldByMortgagee).toBe(a.final);
    expect(f.summary.pending).toBe(a.progress);
    expect(f.events).toHaveLength(5);
    const pos = new Map(f.events.map((e, i) => [e.id, i]));
    for (const e of f.events) if (e.relatesToId !== null) expect(pos.get(e.relatesToId)!).toBeLessThan(pos.get(e.id)!);
    expect(pos.get(ids.settled)!).toBeLessThan(pos.get(ids.ref)!);
    const sim = f.events.find((e) => e.id === ids.sim)!;
    expect(sim.mode).toBe("simulated");
    expect(f.events.find((e) => e.id === ids.ref)!.installment).toBe("deposit");
    expect(f.events.find((e) => e.id === ids.ref)!.installmentKind).toBeNull();
    const direct = await asMember(w, w.ownerA, (c) => paymentEvents(c, ea.agreementId));
    expect(direct.map((e) => e.id)).toEqual(f.events.map((e) => e.id));
  });
});
