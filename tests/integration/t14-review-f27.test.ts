import { dollars, simulatedEventFromData } from "@rooftec/domain";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { canonicalJson } from "@rooftec/domain";
import { recordSimulatedInbound } from "../../server/payment-inbound";
import { approvedProject, attemptWithMessage, prepareAgreement, sha256 } from "./agreement-helpers";
import { hasDatabase, type World } from "./helpers";
import { executedAt, invoice, ledger, pay, paymentApiWorld, postSchedule, settled, today, type ExecutedAt } from "./payment-api-helpers";
import { asMember } from "./payment-sql-helpers";
import { key } from "./quote-helpers";

// T14 review F27 (tests): (A) the SQL money functions and the domain ledgerSummary on the same rows, (B) raw-SQL and API
// writers on one agreement at once (no 40P01), (C) the uniqueness the Payments page relies on. Synthetic values only.

/** A fresh event id with no run of 12 digits (the card-like guard). */
const evt = () => key("evt").replace(/[0-9]/g, (d) => "ghijklmnop"[Number(d)]!);

describe.skipIf(!hasDatabase)("T14 review F27", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentApiWorld("t14f27", { paymentSeams: { simulatedProvider: true } });
  });
  afterAll(async () => w?.close());

  const companyOf = async (agreementId: string) => (await w.pool.query("select company_id from agreement where id = $1", [agreementId])).rows[0].company_id as string;
  const scheduleIds = async (agreementId: string) =>
    (await w.pool.query("select id from payment_schedule where agreement_id = $1 order by schedule_number", [agreementId])).rows.map((r) => r.id as string);
  const sqlCollected = async (agreementId: string) =>
    BigInt((await w.pool.query("select money_collected($1, $2)::text as v", [await companyOf(agreementId), agreementId])).rows[0].v);
  const sqlPaid = async (agreementId: string, scheduleId: string, kind: string) =>
    BigInt((await w.pool.query("select installment_paid_cents($1, $2, $3::installment_kind)::text as v", [await companyOf(agreementId), scheduleId, kind])).rows[0].v);

  /** The summary the Payments GET returns, as integer cents. */
  async function summaryOf(e: ExecutedAt) {
    const page = await ledger(w, e.projectId);
    expect(page.status, JSON.stringify(page.body)).toBe(200);
    const s = page.body.summary;
    const cents = (v: string) => dollars(v);
    return {
      collected: cents(s.collected), pending: cents(s.pending), failed: cents(s.failed), held: cents(s.heldByMortgagee), simulated: cents(s.simulated),
      refunded: cents(s.refunded), reversed: cents(s.reversed),
      paid: { deposit: cents(s.perInstallment.deposit.paid), progress: cents(s.perInstallment.progress.paid), final: cents(s.perInstallment.final.paid) },
    };
  }

  /** SQL and the domain on the same rows: money_collected = collected, and each installment's paid, for every schedule of the agreement. */
  async function expectParity(e: ExecutedAt, label: string) {
    const s = await summaryOf(e);
    expect(await sqlCollected(e.agreementId), `${label}: money_collected vs collected`).toBe(s.collected);
    for (const sid of await scheduleIds(e.agreementId)) {
      for (const kind of ["deposit", "progress", "final"] as const) {
        expect(await sqlPaid(e.agreementId, sid, kind), `${label}: installment_paid_cents ${kind} on ${sid}`).toBe(s.paid[kind]);
      }
    }
    return s;
  }

  it("A. money_collected / installment_paid_cents equal the domain ledgerSummary across every kind, a supersede and a reversal", async () => {
    const e = await executedAt(w, "8140.00");
    const day = await today(w);
    const sched = await postSchedule(w, e.agreementId, { deposit: "2442.00", progress: "2442.00", final: "3256.00" });
    expect(sched.status, JSON.stringify(sched.body)).toBe(201);
    const ok = (r: { status: number; body: unknown }) => {
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      return r as { status: number; body: { payment: { id: string } } };
    };

    const dep = ok(await pay(w, e.agreementId, settled("2442.00", "deposit", day)));
    ok(await pay(w, e.agreementId, { kind: "refund", amount: "244.20", relatesTo: dep.body.payment.id, payerType: "homeowner", occurredOn: day }));
    const p1 = ok(await pay(w, e.agreementId, { kind: "pending", amount: "2442.00", installment: "progress", payerType: "homeowner", occurredOn: day }));
    ok(await pay(w, e.agreementId, { kind: "failed", amount: "2442.00", relatesTo: p1.body.payment.id, payerType: "homeowner", occurredOn: day }));
    const p2 = ok(await pay(w, e.agreementId, { kind: "pending", amount: "2442.00", installment: "progress", payerType: "homeowner", occurredOn: day }));
    ok(await pay(w, e.agreementId, { kind: "settled", amount: "2442.00", relatesTo: p2.body.payment.id, payerType: "homeowner", occurredOn: day, tender: "Check 2201" }));
    const held = ok(await pay(w, e.agreementId, { kind: "held_by_mortgagee", amount: "3256.00", installment: "final", payerType: "mortgagee", occurredOn: day }));
    const rel = ok(await pay(w, e.agreementId, { kind: "released_by_mortgagee", amount: "3256.00", relatesTo: held.body.payment.id, payerType: "mortgagee", occurredOn: day }));
    const fin = ok(await pay(w, e.agreementId, { kind: "settled", amount: "3256.00", relatesTo: rel.body.payment.id, payerType: "mortgagee", occurredOn: day, tender: "Lender check" }));
    const sim = await w.request(w.ownerA, "POST", "/api/simulated-provider/events", { agreementId: e.agreementId, eventId: "f27-sim-evt-aaaa", kind: "settled", amount: "2442.00", installment: "deposit", payerType: "homeowner", occurredOn: day });
    expect(sim.status, JSON.stringify(sim.body)).toBe(201);

    const s = await expectParity(e, "first schedule");
    expect(s.collected).toBe(789580n);
    expect(s.paid).toEqual({ deposit: 219780n, progress: 244200n, final: 325600n });
    expect(s).toMatchObject({ pending: 0n, failed: 244200n, held: 0n, simulated: 244200n, refunded: 24420n, reversed: 0n });

    // Supersede (no invoice yet): different amounts that still sum to the contract; payments belong to the agreement, not the schedule.
    const second = await postSchedule(w, e.agreementId, { deposit: "1000.00", progress: "3000.00", final: "4140.00" });
    expect(second.status, JSON.stringify(second.body)).toBe(201);
    expect((await scheduleIds(e.agreementId)).length).toBe(2);
    const s2 = await expectParity(e, "superseded schedule");
    expect(s2.collected).toBe(789580n);
    expect(s2.paid).toEqual({ deposit: 219780n, progress: 244200n, final: 325600n });

    // A full reversal of the released-then-settled row: the walk from the reversal reaches the final installment.
    ok(await pay(w, e.agreementId, { kind: "reversal", amount: "3256.00", relatesTo: fin.body.payment.id, payerType: "mortgagee", occurredOn: day }));
    const s3 = await expectParity(e, "after reversal");
    expect(s3.collected).toBe(463980n);
    expect(s3.paid.final).toBe(0n);
    expect(s3.reversed).toBe(325600n);
    expect(s3).toMatchObject({ pending: 0n, failed: 244200n, held: 0n, simulated: 244200n });
  });

  // ---------------------------------------------------------------- B
  /** One raw inbound + payment pair as the request role, on the current schedule (looked up in the same statement). */
  async function rawPair(e: ExecutedAt, kind: "settled" | "pending", amount: bigint, installment: "deposit" | "progress" | "final") {
    const eventId = evt();
    const payload = canonicalJson({ kind, amount, installment, relatesTo: null, payerType: "homeowner", occurredOn: "2027-03-01", payerContactId: null, tender: kind === "settled" ? "Check 1" : null, reference: null });
    return asMember(w, w.ownerA, async (c: pg.PoolClient) => {
      const ins = await c.query<{ id: string }>(
        `insert into inbound_event (company_id, project_id, agreement_id, source, event_id, payload_canonical, payload_sha256, capability_mode, received_by, received_xact)
         select a.company_id, a.project_id, a.id, 'manual', $2, $3, $4, 'manual', app_user_id(), 0 from agreement a where a.id = $1 returning id`,
        [e.agreementId, eventId, payload, sha256(payload)],
      );
      await c.query(
        `insert into payment_event (company_id, project_id, agreement_id, schedule_id, inbound_event_id, kind, amount_cents, installment_kind, payer_type,
                                    occurred_on, tender, capability_mode, recorded_by, recorded_xact)
         select a.company_id, a.project_id, a.id,
                (select s.id from payment_schedule s where s.agreement_id = a.id order by s.schedule_number desc limit 1),
                $2::uuid, $3::payment_event_kind, $4::bigint, $5::installment_kind, 'homeowner', '2027-03-01'::date, $6, 'manual', app_user_id(), 0
           from agreement a where a.id = $1`,
        [e.agreementId, ins.rows[0]!.id, kind, amount.toString(), installment, kind === "settled" ? "Check 1" : null],
      );
    });
  }

  // Gates 2 (Carson, 2026-12-16): schedule_invoiced, already_invoiced and exceeds_due are now the warning "acknowledge_required" (nothing is written until it is acknowledged).
  const KNOWN_409 = new Set(["acknowledge_required", "schedule_invoiced", "already_invoiced", "exceeds_due", "nothing_due", "key_reused"]);

  it("B. raw-SQL and API writers on one agreement at once: no 40P01, no 5xx, only the documented refusals; SQL equals the domain afterwards", async () => {
    const e = await executedAt(w, "8140.00");
    const day = await today(w);
    expect((await postSchedule(w, e.agreementId, { deposit: "2442.00", progress: "2442.00", final: "3256.00" })).status).toBe(201);
    expect((await pay(w, e.agreementId, settled("2442.00", "deposit", day))).status).toBe(201);

    const seen: string[] = [];
    const bad: string[] = [];
    const guardCodes = /schedule_invoiced|already_invoiced|exceeds_due|nothing_due|overpaid|not_executed|related_event|schedule_superseded|installment/;
    const http = async (label: string, p: Promise<{ status: number; body: any }>) => {
      const r = await p;
      seen.push(`${label} ${r.status}${r.body?.error ? " " + r.body.error : ""}`);
      if (r.status >= 500) bad.push(`${label}: ${r.status} ${JSON.stringify(r.body)}`);
      else if (r.status === 409 && !KNOWN_409.has(r.body?.error)) bad.push(`${label}: undocumented 409 ${JSON.stringify(r.body)}`);
      else if (r.status >= 400 && r.status !== 409) bad.push(`${label}: ${r.status} ${JSON.stringify(r.body)}`);
    };
    const raw = async (label: string, p: Promise<unknown>) => {
      try {
        await p;
        seen.push(`${label} ok`);
      } catch (error) {
        const x = error as { code?: string; message?: string };
        seen.push(`${label} ${x.code}`);
        if (x.code === "40P01") bad.push(`${label}: DEADLOCK ${x.message}`);
        // 23514 "a payment is on the agreement's current schedule": the raw statement read the current schedule before the guard took the
        // payments lock, and a concurrent supersede committed a newer one in between. The guard re-reads under the lock and refuses the stale
        // row, which is the documented refusal (like schedule_superseded for the API writers); no row is written. That is an interleaving of
        // the test's own two-step raw writer, not a code race, so it is an allowed outcome here and the invariant stays: no deadlock, no 5xx,
        // no undocumented refusal, and SQL equals the domain afterwards.
        else if (x.code === "23514" && /a payment is on the agreement's current schedule/.test(x.message ?? "")) seen.push(`${label} (stale schedule refused)`);
        else if (!(x.code === "23505" || x.code === "42501" || (x.code === "RT409" && guardCodes.test(x.message ?? "")))) bad.push(`${label}: ${x.code} ${x.message}`);
      }
    };

    for (let round = 1; round <= 3; round++) {
      // An unapplied inbound settle and a refund waiting for it (applied by the apply route, concurrently).
      const settle = simulatedEventFromData({ eventId: `f27-r${round}-settle-` + evt().slice(4, 16), kind: "settled", amount: "10.00", installment: "deposit", payerType: "homeowner", occurredOn: day });
      const S = await asMember(w, w.ownerA, (c) => recordSimulatedInbound(c, e.agreementId, settle));
      const refund = await w.request(w.ownerA, "POST", "/api/simulated-provider/events", { agreementId: e.agreementId, eventId: `f27-r${round}-refund-` + evt().slice(4, 16), kind: "refund", amount: "1.00", relatesTo: S.inboundId, payerType: "homeowner", occurredOn: day });
      expect(refund.status, JSON.stringify(refund.body)).toBe(202);
      const invoices = (await w.pool.query("select id from payment_document where agreement_id = $1 and kind = 'invoice' order by created_at", [e.agreementId])).rows.map((r) => r.id as string);

      const ops: Promise<void>[] = [
        raw("raw-settled-1", rawPair(e, "settled", 100n, "progress")),
        raw("raw-settled-2", rawPair(e, "settled", 100n, "deposit")),
        raw("raw-pending", rawPair(e, "pending", 100n, "final")),
        raw("raw-settled-3", rawPair(e, "settled", 100n, "progress")),
        http("api-pay-1", pay(w, e.agreementId, settled("1.00", "progress", day))),
        http("api-pay-2", pay(w, e.agreementId, settled("1.00", "final", day))),
        http("api-pay-3", pay(w, e.agreementId, { kind: "pending", amount: "1.00", installment: "progress", payerType: "homeowner", occurredOn: day })),
        http("apply-S", w.request(w.ownerA, "POST", `/api/inbound-events/${S.inboundId}/apply`, {})),
        http("apply-S-again", w.request(w.ownerA, "POST", `/api/inbound-events/${S.inboundId}/apply`, {})),
        http("apply-refund", w.request(w.ownerA, "POST", `/api/inbound-events/${refund.body.inboundId}/apply`, {})),
        http("invoice-progress", invoice(w, e.agreementId, "progress")),
        http("invoice-final", invoice(w, e.agreementId, "final")),
        http("supersede-1", postSchedule(w, e.agreementId, { deposit: "2442.00", progress: "2442.00", final: "3256.00" })),
        http("supersede-2", postSchedule(w, e.agreementId, { deposit: "2000.00", progress: "2884.00", final: "3256.00" })),
        http("ledger", ledger(w, e.projectId)),
      ];
      for (const inv of invoices.slice(0, 2)) {
        ops.push(http("credit-memo", w.request(w.ownerA, "POST", `/api/payment-documents/${inv}/credit-memos`, { idempotencyKey: key("cm"), amount: "1.00", reason: "Goodwill" })));
      }
      await Promise.all(ops);
    }

    if (process.env.F27_DEBUG) console.log(seen.join("; "));
    expect(bad, `observed: ${seen.join("; ")}`).toEqual([]);
    await expectParity(e, "after the mixed writers");
  });

  // ---------------------------------------------------------------- C
  it("C. the two partial unique indexes exist, a second live agreement on a version is refused, and cancelled and voided are final", async () => {
    const idx = await w.pool.query("select indexname, indexdef from pg_indexes where tablename = 'agreement' and indexname in ('agreement_one_live_per_version', 'agreement_one_executed_per_project') order by 1");
    const defs = Object.fromEntries(idx.rows.map((r) => [r.indexname as string, r.indexdef as string]));
    expect(defs.agreement_one_executed_per_project).toMatch(/CREATE UNIQUE INDEX .* \(company_id, project_id\) WHERE \(state = 'executed'::/);
    expect(defs.agreement_one_live_per_version).toMatch(/CREATE UNIQUE INDEX .* \(company_id, version_id\) WHERE \(state <> 'voided'::/);

    // A second agreement on an executed version, and then on a cancelled one, is refused over HTTP.
    const e = await executedAt(w, "8140.00");
    const again = await w.request(w.ownerA, "POST", `/api/quote-versions/${e.versionId}/agreements`, { idempotencyKey: key("agreement"), signers: [{ relationship: "owner", projectContactId: e.owner.projectContactId }], paperOfRecord: "rooftec_pdf", ownerCheck: { source: "county_record", on: "2026-11-02" } });
    expect(again.status, JSON.stringify(again.body)).toBe(409);
    expect(again.body.error).toBe("agreement_exists");

    const sent = new Date(Date.now() - 3600_000).toISOString();
    const got = new Date(Date.now() - 1800_000).toISOString();
    const c = await w.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/cancellation`, { customerSentAt: sent, receivedAt: got, method: "mail", note: "Synthetic: notice by mail", revision: e.revision });
    expect(c.status, JSON.stringify(c.body)).toBe(200);
    const after = await w.request(w.ownerA, "POST", `/api/quote-versions/${e.versionId}/agreements`, { idempotencyKey: key("agreement"), signers: [{ relationship: "owner", projectContactId: e.owner.projectContactId }], paperOfRecord: "rooftec_pdf", ownerCheck: { source: "county_record", on: "2026-11-02" } });
    expect(after.status, JSON.stringify(after.body)).toBe(409);
    // The Payments GET still answers for the cancelled agreement (it is the latest executed-or-cancelled one).
    expect((await ledger(w, e.projectId)).status).toBe(200);

    // Cancelled is final: the request role and the owner pool (triggers fire for both) cannot move it back.
    await asMember(w, w.ownerA, async (cl) => {
      expect(await attemptWithMessage(cl, "update agreement set state = 'executed' where id = $1", [e.agreementId])).toMatch(/^42501: agreement .* is cancelled, which is final/);
    });
    const client = await w.pool.connect();
    try {
      await client.query("begin");
      expect(await attemptWithMessage(client, "update agreement set state = 'executed' where id = $1", [e.agreementId])).toMatch(/^42501: agreement .* is cancelled, which is final/);
    } finally {
      await client.query("rollback");
      client.release();
    }

    // Voided is final too: an approved agreement is voided, and cannot come back.
    const ap = await approvedProject(w, false);
    const prepared = await prepareAgreement(w, ap.versionId, [{ projectContactId: ap.owner.projectContactId }]);
    const owner = await w.pool.connect();
    try {
      // No route voids an agreement yet and the request role holds no UPDATE grant for it: the move is made on the owner login (triggers still fire).
      await owner.query("begin");
      await owner.query("select set_config('app.company_id', $1, true), set_config('app.user_id', $2, true)", [w.companyA, w.ownerA.userId]);
      await owner.query("update agreement set state = 'voided', void_reason = 'Synthetic: replaced', voided_by = $2, voided_at = now() where id = $1", [prepared.id, w.ownerA.userId]);
      expect(await attemptWithMessage(owner, "update agreement set state = 'approved' where id = $1", [prepared.id])).toMatch(/^42501: agreement .* is voided, which is final/);
      expect(await attemptWithMessage(owner, "update agreement set state = 'executed' where id = $1", [prepared.id])).toMatch(/^42501: agreement .* is voided, which is final/);
    } finally {
      await owner.query("rollback");
      owner.release();
    }
  });
});
