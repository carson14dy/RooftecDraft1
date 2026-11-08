import { canonicalJson } from "@rooftec/domain";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { attemptWithMessage, sha256 } from "./agreement-helpers";
import { hasDatabase, type World } from "./helpers";
import { asMember, executedAgreement, paymentsWorld, rawSchedule, splitThree, type ExecutedAgreement } from "./payment-sql-helpers";
import { key } from "./quote-helpers";

// T14 review F24: each guard clause in migration 017 that no other test pinned, plus the conflict clause's same-agreement rule.
// Every refusal is attempted as a request session (rooftec_app, row-level security on) and rolled back. Synthetic values only.

const evt = () => key("evt").replace(/[0-9]/g, (d) => "ghijklmnop"[Number(d)]!);

const payload = (amount: bigint, installment: string | null = "deposit", occurredOn = "2027-03-01") =>
  canonicalJson({ kind: "settled", amount, installment, relatesTo: null, payerType: "homeowner", occurredOn, payerContactId: null, tender: null, reference: null });

async function inbound(c: pg.PoolClient, s: { agreementId: string; projectId: string; eventId?: string; payload: string; conflictsWith?: string | null }): Promise<string> {
  const { rows } = await c.query<{ id: string }>(
    `insert into inbound_event (company_id, project_id, agreement_id, source, event_id, payload_canonical, payload_sha256, capability_mode, conflicts_with_id, received_by, received_xact)
     select a.company_id, $2::uuid, a.id, 'manual', $3, $4, $5, 'manual', $6::uuid, app_user_id(), 0 from agreement a where a.id = $1
     returning id`,
    [s.agreementId, s.projectId, s.eventId ?? evt(), s.payload, sha256(s.payload), s.conflictsWith ?? null],
  );
  return rows[0]!.id;
}

async function payment(
  c: pg.PoolClient,
  s: { inboundId: string; agreementId: string; projectId: string; scheduleId: string; amount: bigint; payerContactId?: string | null },
): Promise<string> {
  const { rows } = await c.query<{ id: string }>(
    `insert into payment_event (company_id, project_id, agreement_id, schedule_id, inbound_event_id, kind, amount_cents, installment_kind, payer_type, payer_contact_id,
                                occurred_on, capability_mode, recorded_by, recorded_xact)
     select a.company_id, $2::uuid, a.id, $3::uuid, $4::uuid, 'settled', $5::bigint, 'deposit', 'homeowner', $6::uuid,
            '2027-03-01'::date, 'manual', app_user_id(), 0 from agreement a where a.id = $1
     returning id`,
    [s.agreementId, s.projectId, s.scheduleId, s.inboundId, s.amount.toString(), s.payerContactId ?? null],
  );
  return rows[0]!.id;
}

describe.skipIf(!hasDatabase)("T14 review F24: ledger guard clauses", () => {
  let w: World;
  let x: ExecutedAgreement;
  let y: ExecutedAgreement;
  let sx: string;
  let amounts: { deposit: bigint; progress: bigint; final: bigint };
  beforeAll(async () => {
    w = await paymentsWorld("t14f24");
    x = await executedAgreement(w);
    y = await executedAgreement(w);
    amounts = splitThree(x.totalCents);
    sx = await asMember(w, w.ownerA, (c) => rawSchedule(c, { agreementId: x.agreementId, amounts }));
  });
  afterAll(async () => w?.close());

  const attempt = (fn: (c: pg.PoolClient) => Promise<unknown>) => asMember(w, w.ownerA, (c) => attemptWithMessage(c, () => fn(c)));

  it("1. an inbound event is for its agreement's project", async () => {
    const m = await attempt((c) => inbound(c, { agreementId: x.agreementId, projectId: y.projectId, payload: payload(amounts.deposit) }));
    expect(m).toMatch(/^23514: an inbound event is for its agreement's project/);
    const ok = await attempt((c) => inbound(c, { agreementId: x.agreementId, projectId: x.projectId, payload: payload(amounts.deposit) }));
    expect(ok).toBe("no error");
  });

  it("2. a conflict may not name a conflict", async () => {
    const m = await attempt(async (c) => {
      const eventId = evt();
      const original = await inbound(c, { agreementId: x.agreementId, projectId: x.projectId, eventId, payload: payload(amounts.deposit) });
      const first = await inbound(c, { agreementId: x.agreementId, projectId: x.projectId, eventId, payload: payload(amounts.deposit, "deposit", "2027-03-02"), conflictsWith: original });
      await inbound(c, { agreementId: x.agreementId, projectId: x.projectId, eventId, payload: payload(amounts.deposit, "deposit", "2027-03-03"), conflictsWith: first });
    });
    expect(m).toMatch(/^23514: a conflict names the original delivery/);
  });

  it("3. a payment is for its inbound event's agreement and, separately, its project", async () => {
    const other = await attempt(async (c) => {
      const inboundId = await inbound(c, { agreementId: x.agreementId, projectId: x.projectId, payload: payload(amounts.deposit) });
      await payment(c, { inboundId, agreementId: y.agreementId, projectId: x.projectId, scheduleId: sx, amount: amounts.deposit });
    });
    expect(other).toMatch(/^23514: a payment is for its inbound event's agreement and project/);
    const otherProject = await attempt(async (c) => {
      const inboundId = await inbound(c, { agreementId: x.agreementId, projectId: x.projectId, payload: payload(amounts.deposit) });
      await payment(c, { inboundId, agreementId: x.agreementId, projectId: y.projectId, scheduleId: sx, amount: amounts.deposit });
    });
    expect(otherProject).toMatch(/^23514: a payment is for its inbound event's agreement and project/);
    const ok = await attempt(async (c) => {
      const inboundId = await inbound(c, { agreementId: x.agreementId, projectId: x.projectId, payload: payload(amounts.deposit) });
      await payment(c, { inboundId, agreementId: x.agreementId, projectId: x.projectId, scheduleId: sx, amount: amounts.deposit });
    });
    expect(ok).toBe("no error");
  });

  it("4. a payment is on the agreement's current schedule", async () => {
    const e = await executedAgreement(w);
    const a = splitThree(e.totalCents);
    const m = await asMember(w, w.ownerA, async (c) => {
      const s1 = await rawSchedule(c, { agreementId: e.agreementId, amounts: a });
      await rawSchedule(c, { agreementId: e.agreementId, amounts: a, scheduleNumber: 2, supersedesId: s1 });
      return attemptWithMessage(c, async () => {
        const inboundId = await inbound(c, { agreementId: e.agreementId, projectId: e.projectId, payload: payload(a.deposit) });
        await payment(c, { inboundId, agreementId: e.agreementId, projectId: e.projectId, scheduleId: s1, amount: a.deposit });
      });
    });
    expect(m).toMatch(/^23514: a payment is on the agreement's current schedule/);
  });

  it("5. the payer is a contact on the agreement's project", async () => {
    const body = (id: string | null) => canonicalJson({ kind: "settled", amount: amounts.deposit, installment: "deposit", relatesTo: null, payerType: "homeowner", occurredOn: "2027-03-01", payerContactId: id, tender: null, reference: null });
    const m = await attempt(async (c) => {
      const inboundId = await inbound(c, { agreementId: x.agreementId, projectId: x.projectId, payload: body(y.ownerProjectContactId) });
      await payment(c, { inboundId, agreementId: x.agreementId, projectId: x.projectId, scheduleId: sx, amount: amounts.deposit, payerContactId: y.ownerProjectContactId });
    });
    expect(m).toMatch(/^23514: the payer is a contact on the agreement's project/);
    const ok = await attempt(async (c) => {
      const inboundId = await inbound(c, { agreementId: x.agreementId, projectId: x.projectId, payload: body(x.ownerProjectContactId) });
      await payment(c, { inboundId, agreementId: x.agreementId, projectId: x.projectId, scheduleId: sx, amount: amounts.deposit, payerContactId: x.ownerProjectContactId });
    });
    expect(ok).toBe("no error");
  });

  it("6. a conflict is on the same agreement as the original it names; a same-agreement conflict still inserts", async () => {
    const eventId = evt();
    const m = await attempt(async (c) => {
      const original = await inbound(c, { agreementId: y.agreementId, projectId: y.projectId, eventId, payload: payload(amounts.deposit) });
      await inbound(c, { agreementId: x.agreementId, projectId: x.projectId, eventId, payload: payload(amounts.deposit, "deposit", "2027-03-02"), conflictsWith: original });
    });
    expect(m).toMatch(/^23514: a conflict names the original delivery/);
    const ok = await attempt(async (c) => {
      const original = await inbound(c, { agreementId: x.agreementId, projectId: x.projectId, eventId, payload: payload(amounts.deposit) });
      await inbound(c, { agreementId: x.agreementId, projectId: x.projectId, eventId, payload: payload(amounts.deposit, "deposit", "2027-03-02"), conflictsWith: original });
    });
    expect(ok).toBe("no error");
  });
});
