import { depositCap, formatDollars, manualPaymentFromData, simulatedEventFromData, type PaymentInput, type SimulatedEventInput } from "@rooftec/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { localDay, seedContact, setS49 } from "./agreement-helpers";
import { hasDatabase, type World } from "./helpers";
import { RULE_CAP_ON, asMember, executedAgreement, paymentsWorld, rawSchedule, splitThree, type ExecutedAgreement } from "./payment-sql-helpers";
import { key } from "./quote-helpers";
import { readyToExecute } from "./agreement-helpers";
import {
  applyInboundEvent,
  recordManualInbound,
  recordSimulatedInbound,
  resumeAgreement,
  resumeInboundEvents,
  unappliedInbound,
} from "../../server/payment-inbound";

// T14 stage 3 (O2b): the inbound events library at function level. Record (tx1) and apply (tx2) are separate
// transactions; every write runs through withTenant on the request pool as an active Owner/Admin. Synthetic values only.

/** A fresh event id with no long run of digits (a random hex id could hold 12 in a row, which the guard refuses as card-like). */
const evt = () => key("evt").replace(/[0-9]/g, (d) => "ghijklmnop"[Number(d)]!);

describe.skipIf(!hasDatabase)("T14: inbound events library", () => {
  let w: World;
  let day: string;
  beforeAll(async () => {
    w = await paymentsWorld("t14inbound");
    day = await localDay(w);
  });
  afterAll(async () => w?.close());

  const tenantA = () => ({ companyId: w.companyA, userId: w.ownerA.userId });

  async function fresh(over: { rule?: object; amounts?: (t: bigint) => { deposit: bigint; progress: bigint; final: bigint } } = {}) {
    const ea = await executedAgreement(w);
    const amounts = over.amounts ? over.amounts(ea.totalCents) : splitThree(ea.totalCents);
    await asMember(w, w.ownerA, (c) => rawSchedule(c, { agreementId: ea.agreementId, amounts, depositRule: over.rule }));
    return { ea, amounts };
  }

  const manual = (o: Record<string, unknown> & { kind: string; amount: bigint }): PaymentInput =>
    manualPaymentFromData({ payerType: "homeowner", occurredOn: day, ...o, amount: formatDollars(o.amount) });
  const simulated = (o: Record<string, unknown> & { kind: string; amount: bigint; eventId?: string }): SimulatedEventInput =>
    simulatedEventFromData({ eventId: evt(), payerType: "homeowner", occurredOn: day, ...o, amount: formatDollars(o.amount) });

  const rec = (ea: ExecutedAgreement, input: PaymentInput, k: string = evt(), m = w.ownerA) =>
    asMember(w, m, (c) => recordManualInbound(c, ea.agreementId, k, input));
  const recSim = (ea: ExecutedAgreement, input: SimulatedEventInput) => asMember(w, w.ownerA, (c) => recordSimulatedInbound(c, ea.agreementId, input));
  const counts = async (ea: ExecutedAgreement) => {
    const q = async (t: string) => Number((await w.pool.query(`select count(*)::int as n from ${t} where agreement_id = $1`, [ea.agreementId])).rows[0].n);
    return { inbound: await q("inbound_event"), payments: await q("payment_event") };
  };
  const refuses = (p: Promise<unknown>, status: number, code: string) => expect(p).rejects.toMatchObject({ status, code });

  it("1. records and applies a settled deposit once; the payment id is the inbound id", async () => {
    const { ea, amounts } = await fresh();
    const r = await rec(ea, manual({ kind: "settled", amount: amounts.deposit, installment: "deposit" }));
    expect(r.replayed).toBe(false);
    const a = await applyInboundEvent(w.requests, tenantA(), r.inboundId);
    expect(a).toEqual({ status: "applied", paymentEventId: r.inboundId, replayed: false });
    expect(await counts(ea)).toEqual({ inbound: 1, payments: 1 });
    const again = await applyInboundEvent(w.requests, tenantA(), r.inboundId);
    expect(again).toEqual({ status: "applied", paymentEventId: r.inboundId, replayed: true });
    expect(await counts(ea)).toEqual({ inbound: 1, payments: 1 });
  });

  it("2. a reused key: same input replays, another amount is 409 key_reused", async () => {
    const { ea, amounts } = await fresh();
    const k = evt();
    const input = manual({ kind: "pending", amount: amounts.deposit, installment: "deposit" });
    const first = await rec(ea, input, k);
    const same = await rec(ea, input, k);
    expect(same).toEqual({ inboundId: first.inboundId, replayed: true });
    await refuses(rec(ea, manual({ kind: "pending", amount: amounts.deposit + 1n, installment: "deposit" }), k), 409, "key_reused");
    expect((await counts(ea)).inbound).toBe(1);
  });

  it("3. counts in-flight manual refunds against the settled amount", async () => {
    const { ea, amounts } = await fresh();
    const d = amounts.deposit;
    const s = await rec(ea, manual({ kind: "settled", amount: d, installment: "deposit" }));
    await applyInboundEvent(w.requests, tenantA(), s.inboundId);
    const half = d / 2n;
    await rec(ea, manual({ kind: "refund", amount: half, relatesTo: s.inboundId }));
    await refuses(rec(ea, manual({ kind: "refund", amount: d - half + 1n, relatesTo: s.inboundId })), 409, "exceeds_settled");
    const refunds = await w.pool.query("select count(*)::int as n from inbound_event where agreement_id = $1 and payload_canonical like '%\"kind\":\"refund\"%'", [ea.agreementId]);
    expect(refunds.rows[0].n).toBe(1);
  });

  it("4. a refund naming a pending row and a partial reversal are refused", async () => {
    const { ea, amounts } = await fresh();
    const p = await rec(ea, manual({ kind: "pending", amount: amounts.deposit, installment: "deposit" }));
    await refuses(rec(ea, manual({ kind: "refund", amount: 100n, relatesTo: p.inboundId })), 409, "wrong_related_kind");
    const s = await rec(ea, manual({ kind: "settled", amount: amounts.progress, installment: "progress" }));
    await applyInboundEvent(w.requests, tenantA(), s.inboundId);
    await refuses(rec(ea, manual({ kind: "reversal", amount: amounts.progress - 1n, relatesTo: s.inboundId })), 409, "reversal_not_full");
  });

  it("5. refuses an agreement that is not executed and one without a schedule", async () => {
    const r = await readyToExecute(w);
    await refuses(asMember(w, w.ownerA, (c) => recordManualInbound(c, r.agreement.id, evt(), manual({ kind: "pending", amount: 100n, installment: "deposit" }))), 409, "no_schedule"); // gates 2: with no schedule there is nothing to record against; the not-executed warning is in gates2-payments.test.ts
    const ea = await executedAgreement(w);
    await refuses(rec(ea, manual({ kind: "pending", amount: 100n, installment: "deposit" })), 409, "no_schedule");
  });

  it("6. the payer contact must be an owner, signer or payer on the project", async () => {
    const { ea, amounts } = await fresh();
    const other = await seedContact(w, w.companyA, ea.projectId, "Casey Other", "owner");
    await w.pool.query("update project_contact set role = 'other' where id = $1", [other.projectContactId]);
    const input = (id: string) => manual({ kind: "pending", amount: amounts.deposit, installment: "deposit", payerContactId: id });
    await refuses(rec(ea, input(other.projectContactId)), 400, "invalid");
    const payer = await seedContact(w, w.companyA, ea.projectId, "Pat Payer", "payer");
    const ok = await rec(ea, input(payer.projectContactId));
    expect(ok.replayed).toBe(false);
  });

  it("7. a settled receipt needs the S49 block and a property address; pending does not", async () => {
    const { ea, amounts } = await fresh();
    await setS49(w, w.ownerA, { legalName: null });
    try {
      const settled = manual({ kind: "settled", amount: amounts.deposit, installment: "deposit" });
      // Gates 2 (Carson, 2026-12-16): the receipt's missing fields warn; the payment is recorded once acknowledged and its receipt prints "not set".
      await expect(rec(ea, settled)).rejects.toMatchObject({ status: 409, code: "acknowledge_required", extra: { warnings: [{ key: "payment_document.required_fields", values: { document: "receipt", missing: ["legal name"] } }] } });
      const pending = await rec(ea, manual({ kind: "pending", amount: amounts.deposit, installment: "deposit" }));
      expect(pending.replayed).toBe(false);
    } finally {
      await setS49(w);
    }
    await w.pool.query("update property set address_line = null where id = (select property_id from project where id = $1)", [ea.projectId]);
    await expect(rec(ea, manual({ kind: "settled", amount: amounts.deposit, installment: "deposit" }))).rejects.toMatchObject({
      status: 409,
      code: "acknowledge_required",
      message: expect.stringContaining("property address"),
      extra: { warnings: [{ key: "payment_document.required_fields", values: { document: "receipt", missing: ["property address"] } }] },
    });
  });

  it("8. a revoked recorder's row waits; another active Owner/Admin applies it", async () => {
    const { ea, amounts } = await fresh();
    const made = await w.request(w.ownerA, "POST", "/api/members", { role: "owner_admin", email: "owner2@company-a.test", name: "Owner Two" });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const owner2 = { companyId: w.companyA, userId: made.body.member.user_id as string };
    const r = await asMember(w, { ...w.ownerA, userId: owner2.userId }, (c) =>
      recordManualInbound(c, ea.agreementId, evt(), manual({ kind: "settled", amount: amounts.deposit, installment: "deposit" })),
    );
    const revoked = await w.request(w.ownerA, "DELETE", `/api/members/${made.body.member.id}`);
    expect(revoked.status, JSON.stringify(revoked.body)).toBe(200);
    expect(await applyInboundEvent(w.requests, owner2, r.inboundId)).toEqual({ status: "waiting", reason: "recorder_not_active" });
    expect(await counts(ea)).toEqual({ inbound: 1, payments: 0 });
    const state = await asMember(w, w.ownerA, (c) => unappliedInbound(c, ea.agreementId));
    expect(state).toHaveLength(1);
    expect(state[0]).toMatchObject({ inboundId: r.inboundId, source: "manual", mode: "manual", kind: "settled", reason: "recorder_not_active", conflictsWith: null });
    expect(state[0]!.amount).toBe(formatDollars(amounts.deposit));
    expect(await applyInboundEvent(w.requests, tenantA(), r.inboundId)).toMatchObject({ status: "applied", replayed: false });
    const paid = await w.pool.query("select recorded_by from payment_event where id = $1", [r.inboundId]);
    expect(paid.rows[0].recorded_by).toBe(w.ownerA.userId);
  });

  it("9. simulated deliveries: new, duplicate and conflict", async () => {
    const { ea, amounts } = await fresh();
    const input = simulated({ kind: "pending", amount: amounts.deposit, installment: "deposit" });
    const n = await recSim(ea, input);
    expect(n).toMatchObject({ outcome: "new", conflictsWith: null });
    expect(await applyInboundEvent(w.requests, tenantA(), n.inboundId)).toMatchObject({ status: "applied" });
    const mode = await w.pool.query("select capability_mode from payment_event where id = $1", [n.inboundId]);
    expect(mode.rows[0].capability_mode).toBe("simulated");
    const dup = await recSim(ea, input);
    expect(dup).toMatchObject({ outcome: "duplicate", inboundId: n.inboundId });
    const other = simulated({ eventId: input.eventId, kind: "pending", amount: amounts.deposit + 1n, installment: "deposit" });
    const c = await recSim(ea, other);
    expect(c).toMatchObject({ outcome: "conflict", conflictsWith: n.inboundId });
    expect(c.inboundId).not.toBe(n.inboundId);
    expect((await w.pool.query("select conflicts_with_id from inbound_event where id = $1", [c.inboundId])).rows[0].conflicts_with_id).toBe(n.inboundId);
    expect((await recSim(ea, other)).inboundId).toBe(c.inboundId);
    const before = await counts(ea);
    expect(await applyInboundEvent(w.requests, tenantA(), c.inboundId)).toEqual({ status: "conflict", conflictsWith: n.inboundId });
    expect((await counts(ea)).payments).toBe(before.payments);
    const state = await asMember(w, w.ownerA, (cl) => unappliedInbound(cl, ea.agreementId));
    expect(state.find((s) => s.inboundId === c.inboundId)?.reason).toBe("conflict: needs reconciliation");
    // The same event id on another agreement is refused.
    const b = await fresh();
    await refuses(recSim(b.ea, input), 409, "event_reused");
  });

  it("10. out of order: a refund waits for its settled row, then resumes", async () => {
    const { ea, amounts } = await fresh();
    const s = await recSim(ea, simulated({ kind: "settled", amount: amounts.deposit, installment: "deposit" }));
    const r = await recSim(ea, simulated({ kind: "refund", amount: 1000n, relatesTo: s.inboundId }));
    expect(await applyInboundEvent(w.requests, tenantA(), r.inboundId)).toEqual({ status: "waiting", reason: "related_event" });
    const state = await asMember(w, w.ownerA, (c) => unappliedInbound(c, ea.agreementId));
    expect(state.find((x) => x.inboundId === r.inboundId)?.reason).toBe("related_event");
    expect(await applyInboundEvent(w.requests, tenantA(), s.inboundId)).toMatchObject({ status: "applied" });
    expect(await resumeAgreement(w.requests, tenantA(), ea.agreementId)).toEqual({ applied: 1, waiting: 0 });
    expect((await counts(ea)).payments).toBe(2);
  });

  it("11. resumeInboundEvents applies unapplied rows across the database; a second call applies none", async () => {
    // Company B has no executed-agreement helper here, so only company A's rows are recorded (two agreements).
    const a = await fresh();
    const b = await fresh();
    const x = await recSim(a.ea, simulated({ kind: "pending", amount: a.amounts.deposit, installment: "deposit" }));
    const y = await recSim(b.ea, simulated({ kind: "pending", amount: b.amounts.deposit, installment: "deposit" }));
    const first = await resumeInboundEvents(w.pool, w.requests);
    expect(first.applied).toBeGreaterThanOrEqual(2);
    for (const id of [x.inboundId, y.inboundId]) {
      expect((await w.pool.query("select count(*)::int as n from payment_event where inbound_event_id = $1", [id])).rows[0].n).toBe(1);
    }
    expect((await resumeInboundEvents(w.pool, w.requests)).applied).toBe(0);
  });

  it("12. the failAfterPaymentInsert seam rolls the apply back", async () => {
    const { ea, amounts } = await fresh();
    const r = await rec(ea, manual({ kind: "pending", amount: amounts.deposit, installment: "deposit" }));
    await expect(applyInboundEvent(w.requests, tenantA(), r.inboundId, { seams: { failAfterPaymentInsert: true } })).rejects.toThrow(/injected failure/);
    expect((await counts(ea)).payments).toBe(0);
    expect(await applyInboundEvent(w.requests, tenantA(), r.inboundId)).toMatchObject({ status: "applied" });
  });

  it("13. afterApply runs once per applied row inside the transaction; its failure leaves no payment", async () => {
    const { ea, amounts } = await fresh();
    const r = await rec(ea, manual({ kind: "pending", amount: amounts.deposit, installment: "deposit" }));
    const calls: unknown[] = [];
    const afterApply = async (c: import("pg").PoolClient, p: unknown) => {
      const seen = await c.query("select count(*)::int as n from payment_event where id = $1", [(p as { paymentEventId: string }).paymentEventId]);
      calls.push({ p, seen: seen.rows[0].n });
    };
    await applyInboundEvent(w.requests, tenantA(), r.inboundId, { afterApply });
    expect(calls).toEqual([
      { p: { paymentEventId: r.inboundId, inboundEventId: r.inboundId, agreementId: ea.agreementId, kind: "pending", mode: "manual" }, seen: 1 },
    ]);
    await applyInboundEvent(w.requests, tenantA(), r.inboundId, { afterApply });
    expect(calls).toHaveLength(1);
    const r2 = await rec(ea, manual({ kind: "pending", amount: amounts.progress, installment: "progress" }));
    await expect(
      applyInboundEvent(w.requests, tenantA(), r2.inboundId, {
        afterApply: async () => {
          throw new Error("receipt failed");
        },
      }),
    ).rejects.toThrow(/receipt failed/);
    expect((await counts(ea)).payments).toBe(1);
  });

  it("14. the deposit cap pre-check counts in-flight settled deposits", async () => {
    const { ea, amounts } = await fresh({
      rule: RULE_CAP_ON,
      amounts: (t) => {
        const cap = depositCap(t, { cap: "on", percent: 100000n, maxCents: 100000n });
        if (!cap.known || cap.value === "no_cap") throw new Error("cap expected");
        const rest = t - cap.value;
        return { deposit: cap.value, progress: rest / 2n, final: rest - rest / 2n };
      },
    });
    await rec(ea, manual({ kind: "settled", amount: amounts.deposit, installment: "deposit" }));
    await refuses(rec(ea, manual({ kind: "settled", amount: 1n, installment: "deposit" })), 409, "acknowledge_required"); // gates 2: the cap warns (payment.deposit_over_cap)
  });

  it("15. concurrent refunds: eight of 500 against 3000 leave exactly six rows", async () => {
    const { ea } = await fresh();
    const s = await rec(ea, manual({ kind: "settled", amount: 300000n, installment: "deposit" }));
    await applyInboundEvent(w.requests, tenantA(), s.inboundId);
    const results = await Promise.allSettled(Array.from({ length: 8 }, () => rec(ea, manual({ kind: "refund", amount: 50000n, relatesTo: s.inboundId }))));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(6);
    for (const r of results) if (r.status === "rejected") expect(r.reason).toMatchObject({ status: 409, code: "exceeds_settled" });
    expect((await counts(ea)).inbound).toBe(7);
  });
});
